import type { Server as SocketIOServer, Socket } from 'socket.io';
import {
  CreateRoomPayloadSchema,
  EasyShareAnnounceSchema,
  EasyShareRequestActionSchema,
  EasyShareSendRequestSchema,
  JoinRoomPayloadSchema,
  PeerActionPayloadSchema,
  RelayCiphertextPayloadSchema,
  RenameDevicePayloadSchema,
  RoomSettingsPayloadSchema,
  SignalIcePayloadSchema,
  SignalOfferPayloadSchema,
  UpdateTrustedPayloadSchema,
} from '../types/signaling';
import { EasyShareManager } from '../services/easyShareManager';
import { RoomManager, hashNetworkAddress, normalizeRoomCode } from '../services/roomManager';
import type { RedisBackendLayer } from '../services/redisStore';
import { createServerLogger } from '../utils/logger';

const socketLog = createServerLogger('socket');
const roomLog = createServerLogger('room');

type AckFn = (response: Record<string, unknown>) => void;

function safeAck(ack: unknown, payload: Record<string, unknown>): void {
  if (typeof ack === 'function') {
    (ack as AckFn)(payload);
  }
}

function getSocketIp(socket: Socket): string {
  const forwarded = socket.handshake.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return socket.handshake.address || '127.0.0.1';
}

export function attachSignalingHandlers(
  io: SocketIOServer,
  roomManager: RoomManager,
  redisBackend?: RedisBackendLayer
): () => void {
  const easyShareManager = new EasyShareManager();

  const broadcastEasyShareUpdates = (socketIds: string[]) => {
    for (const targetId of socketIds) {
      const targetSocket = io.sockets.sockets.get(targetId);
      if (!targetSocket) continue;
      targetSocket.emit('easy:peers-updated', {
        peers: easyShareManager.getNearbyPeersFor(targetId),
      });
    }
  };

  // Periodic expiration sweep every 30s
  const sweepTimer = setInterval(() => {
    const expired = roomManager.sweepExpiredRooms();
    for (const item of expired) {
      roomLog.info('Room expired automatically', {
        roomCode: item.code,
        affectedPeers: item.affectedPeerIds.length,
      });
      void redisBackend?.deleteRoomCache(item.code);
      io.to(item.code).emit('room:ended', {
        reason: 'expired',
        message: 'This session expired automatically.',
      });
      for (const peerId of item.affectedPeerIds) {
        const s = io.sockets.sockets.get(peerId);
        s?.leave(item.code);
      }
    }

    const expiredEasyRequests = easyShareManager.sweepExpiredRequests();
    for (const req of expiredEasyRequests) {
      io.to(req.fromSocketId).emit('easy:request-expired', {
        requestId: req.requestId,
        message: 'Easy Share request timed out without a response.',
      });
      io.to(req.targetSocketId).emit('easy:request-cancelled', {
        requestId: req.requestId,
      });
    }
  }, 30_000);

  io.on('connection', (socket) => {
    const clientIp = getSocketIp(socket);
    const networkHash = hashNetworkAddress(clientIp);
    socketLog.info('Peer connected', {
      peerId: socket.id,
      netHash: networkHash,
      transport: socket.conn.transport.name,
    });

    const handleLeave = () => {
      const left = roomManager.leavePeer(socket.id);
      if (!left.roomCode) return;
      socket.leave(left.roomCode);

      if (left.roomEnded) {
        roomLog.info('Room closed (empty)', { roomCode: left.roomCode, peerId: socket.id });
        void redisBackend?.deleteRoomCache(left.roomCode);
        for (const pendingId of left.affectedPeerIds || []) {
          io.to(pendingId).emit('room:ended', {
            reason: 'empty',
            message: 'The room has closed.',
          });
        }
        return;
      }

      if (left.room) {
        roomLog.info(left.wasPending ? 'Pending peer withdrew' : 'Peer left room', {
          roomCode: left.roomCode,
          peerId: socket.id,
          remainingPeers: left.room.peers.length,
        });
        void redisBackend?.cacheRoomSnapshot(left.room);
        io.to(left.roomCode).emit('room:updated', { room: left.room });
        if (!left.wasPending) {
          io.to(left.roomCode).emit('room:peer-left', { peerId: socket.id });
        }
      }
    };

    const handleEasyShareLeave = () => {
      const removed = easyShareManager.removePeer(socket.id);
      if (removed.affectedSocketIds.length > 0) {
        broadcastEasyShareUpdates(removed.affectedSocketIds);
      }
      for (const req of removed.cancelledRequests) {
        if (req.fromSocketId !== socket.id) {
          io.to(req.fromSocketId).emit('easy:request-declined', {
            requestId: req.requestId,
            message: 'The recipient left Easy Share.',
          });
        }
        if (req.targetSocketId !== socket.id) {
          io.to(req.targetSocketId).emit('easy:request-cancelled', {
            requestId: req.requestId,
          });
        }
      }
    };

    socket.on('nearby:discover', (_payload: unknown, ack?: unknown) => {
      const rooms = roomManager.getNearbyRooms(networkHash, socket.id);
      safeAck(ack, { ok: true, rooms });
    });

    // Easy Share (Zero-Sign-In Wave-Pool Radar Discovery & Handshake)
    socket.on('easy:announce', (rawPayload: unknown, ack?: unknown) => {
      const parsed = EasyShareAnnounceSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(ack, {
          ok: false,
          message: parsed.error.issues[0]?.message || 'Invalid Easy Share announce payload.',
        });
        return;
      }

      const { peer, affectedSocketIds } = easyShareManager.announcePeer({
        socketId: socket.id,
        deviceId: parsed.data.deviceId,
        tabInstanceId: parsed.data.tabInstanceId,
        deviceName: parsed.data.deviceName,
        deviceType: parsed.data.deviceType,
        networkHash,
        visible: parsed.data.visible,
        waveGroup: parsed.data.waveGroup ?? null,
      });

      broadcastEasyShareUpdates(affectedSocketIds);
      safeAck(ack, {
        ok: true,
        selfSocketId: socket.id,
        waveGroup: peer.waveGroup,
        peers: easyShareManager.getNearbyPeersFor(socket.id),
      });
    });

    socket.on('easy:ping', (_payload: unknown, ack?: unknown) => {
      const peers = easyShareManager.getNearbyPeersFor(socket.id);
      safeAck(ack, { ok: true, peers });
    });

    socket.on('easy:leave', (_payload: unknown, ack?: unknown) => {
      handleEasyShareLeave();
      safeAck(ack, { ok: true });
    });

    socket.on('easy:send-request', (rawPayload: unknown, ack?: unknown) => {
      const rate = roomManager.checkRateLimit(`easy:${networkHash}`);
      if (!rate.allowed) {
        safeAck(ack, {
          ok: false,
          code: 'RATE_LIMITED',
          message: 'Too many transfer requests. Please wait a moment.',
        });
        return;
      }

      const parsed = EasyShareSendRequestSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(ack, {
          ok: false,
          message: parsed.error.issues[0]?.message || 'Invalid transfer request.',
        });
        return;
      }

      const created = easyShareManager.createTransferRequest({
        fromSocketId: socket.id,
        targetSocketId: parsed.data.targetSocketId,
        roomCode: parsed.data.roomCode,
        joinToken: parsed.data.joinToken,
        files: parsed.data.files,
      });

      if (!created.ok) {
        safeAck(ack, { ok: false, code: created.code, message: created.message });
        return;
      }

      io.to(created.request.targetSocketId).emit('easy:incoming-request', {
        request: created.publicRequest,
      });

      safeAck(ack, {
        ok: true,
        requestId: created.request.requestId,
        expiresAt: created.request.expiresAt,
      });
    });

    socket.on('easy:accept-request', (rawPayload: unknown, ack?: unknown) => {
      const parsed = EasyShareRequestActionSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(ack, { ok: false, message: 'Invalid request identifier.' });
        return;
      }

      const accepted = easyShareManager.acceptTransferRequest(parsed.data.requestId, socket.id);
      if (!accepted.ok) {
        safeAck(ack, { ok: false, message: accepted.message });
        return;
      }

      const receiverPeer = easyShareManager.getPeer(socket.id);
      io.to(accepted.request.fromSocketId).emit('easy:request-accepted', {
        requestId: accepted.request.requestId,
        receiverSocketId: socket.id,
        receiverDeviceName: receiverPeer?.deviceName || 'Nearby Device',
      });

      safeAck(ack, {
        ok: true,
        roomCode: accepted.request.roomCode,
        joinToken: accepted.request.joinToken,
        fromSocketId: accepted.request.fromSocketId,
      });
    });

    socket.on('easy:decline-request', (rawPayload: unknown, ack?: unknown) => {
      const parsed = EasyShareRequestActionSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(ack, { ok: false, message: 'Invalid request identifier.' });
        return;
      }

      const declined = easyShareManager.declineTransferRequest(parsed.data.requestId, socket.id);
      if (!declined.ok) {
        safeAck(ack, { ok: false, message: declined.message });
        return;
      }

      if (declined.request.fromSocketId !== socket.id) {
        io.to(declined.request.fromSocketId).emit('easy:request-declined', {
          requestId: declined.request.requestId,
          message: 'Transfer request was declined.',
        });
      }
      if (declined.request.targetSocketId !== socket.id) {
        io.to(declined.request.targetSocketId).emit('easy:request-cancelled', {
          requestId: declined.request.requestId,
        });
      }
      safeAck(ack, { ok: true });
    });

    socket.on('room:create', (rawPayload: unknown, ack?: unknown) => {
      const parsed = CreateRoomPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        roomLog.warn('Invalid room:create payload', {
          peerId: socket.id,
          issue: parsed.error.issues[0]?.message,
        });
        safeAck(ack, {
          ok: false,
          code: 'INVALID_PAYLOAD',
          message: parsed.error.issues[0]?.message || 'Invalid create room payload.',
        });
        return;
      }

      // Cleanly notify previous room peers if this socket was already in another room
      handleLeave();

      const snapshot = roomManager.createRoom({
        hostId: socket.id,
        deviceId: parsed.data.deviceId,
        deviceName: parsed.data.deviceName,
        deviceType: parsed.data.deviceType,
        publicKeyJwk: parsed.data.publicKeyJwk,
        publicKeyFingerprint: parsed.data.publicKeyFingerprint,
        networkHash,
        requireApproval: parsed.data.requireApproval,
        discoverableOnNetwork: parsed.data.discoverableOnNetwork,
        trustedDeviceIds: parsed.data.trustedDeviceIds,
      });

      socket.join(snapshot.code);
      void redisBackend?.cacheRoomSnapshot(snapshot);
      roomLog.info('Room created', {
        roomCode: snapshot.code,
        hostPeerId: socket.id,
        deviceType: parsed.data.deviceType,
        requireApproval: snapshot.requireApproval,
        activeRooms: roomManager.getActiveRoomCount(),
      });
      safeAck(ack, { ok: true, room: snapshot, selfPeerId: socket.id });
    });

    socket.on('room:join', (rawPayload: unknown, ack?: unknown) => {
      const rate = roomManager.checkRateLimit(`join:${networkHash}`);
      if (!rate.allowed) {
        roomLog.warn('Socket room:join rate limited', {
          peerId: socket.id,
          netHash: networkHash,
          retryAfterMs: rate.retryAfterMs,
        });
        safeAck(ack, {
          ok: false,
          code: 'RATE_LIMITED',
          message: 'Too many join attempts. Please wait a moment and try again.',
        });
        return;
      }

      const parsed = JoinRoomPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        roomLog.warn('Invalid room:join payload', {
          peerId: socket.id,
          issue: parsed.error.issues[0]?.message,
        });
        safeAck(ack, {
          ok: false,
          code: 'INVALID_PAYLOAD',
          message: parsed.error.issues[0]?.message || 'Please enter a valid 6-character room code.',
        });
        return;
      }

      // If switching from another room, cleanly notify previous room peers first
      const targetCode = normalizeRoomCode(parsed.data.roomCode);
      const existingRoom = roomManager.getRoomCodeForPeer(socket.id);
      if (existingRoom && existingRoom !== targetCode) {
        handleLeave();
      }

      const result = roomManager.joinRoom({
        roomCode: parsed.data.roomCode,
        peerId: socket.id,
        deviceId: parsed.data.deviceId,
        joinToken: parsed.data.joinToken,
        deviceName: parsed.data.deviceName,
        deviceType: parsed.data.deviceType,
        publicKeyJwk: parsed.data.publicKeyJwk,
        publicKeyFingerprint: parsed.data.publicKeyFingerprint,
      });

      if (result.status === 'error') {
        roomLog.warn('Room join rejected', {
          roomCode: targetCode,
          peerId: socket.id,
          code: result.code,
        });
        safeAck(ack, { ok: false, code: result.code, message: result.message });
        return;
      }

      if (result.status === 'pending') {
        roomLog.info('Peer queued for host approval', {
          roomCode: result.roomCode,
          peerId: socket.id,
          deviceType: parsed.data.deviceType,
        });
        io.to(result.hostId).emit('room:updated', { room: result.room });
        io.to(result.hostId).emit('room:approval-requested', {
          pendingPeer: result.pendingPeer,
          room: result.room,
        });
        safeAck(ack, {
          ok: true,
          status: 'pending',
          roomCode: result.roomCode,
          selfPeerId: socket.id,
        });
        return;
      }

      socket.join(result.room.code);
      void redisBackend?.cacheRoomSnapshot(result.room);
      roomLog.info('Peer joined room', {
        roomCode: result.room.code,
        peerId: socket.id,
        autoApproved: result.autoApproved,
        peerCount: result.room.peers.length,
      });
      socket.to(result.room.code).emit('room:updated', { room: result.room });
      socket.to(result.room.code).emit('room:peer-joined', {
        peer: result.peer,
        autoApproved: result.autoApproved,
      });
      safeAck(ack, {
        ok: true,
        status: 'joined',
        autoApproved: result.autoApproved,
        room: result.room,
        selfPeerId: socket.id,
      });
    });

    socket.on('room:approve', (rawPayload: unknown, ack?: unknown) => {
      const parsed = PeerActionPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(ack, { ok: false, message: 'Invalid peer identifier.' });
        return;
      }

      const res = roomManager.approvePeer(
        socket.id,
        parsed.data.peerId,
        parsed.data.rememberDevice
      );
      if (!res.ok) {
        roomLog.warn('Peer approval failed', {
          hostPeerId: socket.id,
          targetPeerId: parsed.data.peerId,
          reason: res.message,
        });
        safeAck(ack, { ok: false, message: res.message });
        return;
      }

      const targetSocket = io.sockets.sockets.get(res.peer.id);
      if (targetSocket) {
        targetSocket.join(res.room.code);
        targetSocket.emit('room:approved', { room: res.room, selfPeerId: res.peer.id });
      }
      io.to(res.room.code).emit('room:updated', { room: res.room });
      void redisBackend?.cacheRoomSnapshot(res.room);
      socket.to(res.room.code).emit('room:peer-joined', { peer: res.peer, autoApproved: false });
      roomLog.info('Host approved peer', {
        roomCode: res.room.code,
        peerId: res.peer.id,
        rememberDevice: Boolean(parsed.data.rememberDevice),
        peerCount: res.room.peers.length,
      });
      safeAck(ack, { ok: true, room: res.room, peer: res.peer });
    });

    socket.on('room:trusted-update', (rawPayload: unknown, ack?: unknown) => {
      const parsed = UpdateTrustedPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(ack, { ok: false, message: 'Invalid trusted devices list.' });
        return;
      }
      const res = roomManager.updateTrustedDevices(socket.id, parsed.data.trustedDeviceIds);
      if (!res.ok) {
        safeAck(ack, { ok: false, message: res.message });
        return;
      }
      io.to(res.room.code).emit('room:updated', { room: res.room });
      safeAck(ack, { ok: true, room: res.room });
    });

    socket.on('room:reject', (rawPayload: unknown, ack?: unknown) => {
      const parsed = PeerActionPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(ack, { ok: false, message: 'Invalid peer identifier.' });
        return;
      }

      const res = roomManager.rejectPeer(socket.id, parsed.data.peerId);
      if (!res.ok) {
        safeAck(ack, { ok: false, message: res.message });
        return;
      }

      roomLog.info('Host rejected pending peer', {
        roomCode: res.room.code,
        targetPeerId: parsed.data.peerId,
      });
      io.to(parsed.data.peerId).emit('room:rejected', {
        message: 'The host declined your request to join this room.',
      });
      io.to(res.room.code).emit('room:updated', { room: res.room });
      safeAck(ack, { ok: true, room: res.room });
    });

    socket.on('room:kick', (rawPayload: unknown, ack?: unknown) => {
      const parsed = PeerActionPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(ack, { ok: false, message: 'Invalid peer identifier.' });
        return;
      }

      const res = roomManager.kickPeer(socket.id, parsed.data.peerId);
      if (!res.ok) {
        safeAck(ack, { ok: false, message: res.message });
        return;
      }

      const kickedSocket = io.sockets.sockets.get(res.kickedPeerId);
      if (kickedSocket) {
        kickedSocket.leave(res.room.code);
        kickedSocket.emit('room:kicked', {
          message: 'You were disconnected by the room host.',
        });
      }
      void redisBackend?.cacheRoomSnapshot(res.room);
      io.to(res.room.code).emit('room:updated', { room: res.room });
      io.to(res.room.code).emit('room:peer-left', { peerId: res.kickedPeerId });
      roomLog.info('Host disconnected peer', {
        roomCode: res.room.code,
        kickedPeerId: res.kickedPeerId,
        peerCount: res.room.peers.length,
      });
      safeAck(ack, { ok: true, room: res.room });
    });

    socket.on('room:rename', (rawPayload: unknown, ack?: unknown) => {
      const parsed = RenameDevicePayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(ack, { ok: false, message: 'Invalid device name.' });
        return;
      }
      const res = roomManager.renamePeer(socket.id, parsed.data.deviceName);
      if (!res.ok) {
        safeAck(ack, { ok: false, message: res.message });
        return;
      }
      io.to(res.room.code).emit('room:updated', { room: res.room });
      safeAck(ack, { ok: true, room: res.room });
    });

    socket.on('room:settings', (rawPayload: unknown, ack?: unknown) => {
      const parsed = RoomSettingsPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(ack, { ok: false, message: 'Invalid settings payload.' });
        return;
      }
      const res = roomManager.updateRoomSettings(socket.id, parsed.data);
      if (!res.ok) {
        safeAck(ack, { ok: false, message: res.message });
        return;
      }
      void redisBackend?.cacheRoomSnapshot(res.room);
      io.to(res.room.code).emit('room:updated', { room: res.room });
      roomLog.info('Room settings updated', {
        roomCode: res.room.code,
        requireApproval: res.room.requireApproval,
        discoverableOnNetwork: res.room.discoverableOnNetwork,
      });
      safeAck(ack, { ok: true, room: res.room });
    });

    socket.on('room:end', (_payload: unknown, ack?: unknown) => {
      const res = roomManager.endRoom(socket.id);
      if (!res.ok) {
        safeAck(ack, { ok: false, message: res.message });
        return;
      }
      roomLog.info('Room ended by host', {
        roomCode: res.code,
        affectedPeers: res.affectedPeerIds.length,
      });
      void redisBackend?.deleteRoomCache(res.code);
      for (const peerId of res.affectedPeerIds) {
        const s = io.sockets.sockets.get(peerId);
        if (s) {
          s.leave(res.code);
          if (peerId !== socket.id) {
            s.emit('room:ended', {
              reason: 'host_ended',
              message: 'The host ended this transfer session.',
            });
          }
        }
      }
      safeAck(ack, { ok: true });
    });

    socket.on('room:leave', (_payload: unknown, ack?: unknown) => {
      handleLeave();
      safeAck(ack, { ok: true });
    });

    // WebRTC Signaling Relay (strictly peer-to-peer within the same room)
    socket.on('signal:offer', (rawPayload: unknown) => {
      const parsed = SignalOfferPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) return;
      if (!roomManager.arePeersInSameRoom(socket.id, parsed.data.targetPeerId)) {
        socketLog.warn('Blocked cross-room signal:offer', { fromPeerId: socket.id });
        return;
      }
      io.to(parsed.data.targetPeerId).emit('signal:offer', {
        fromPeerId: socket.id,
        sdp: parsed.data.sdp,
      });
    });

    socket.on('signal:answer', (rawPayload: unknown) => {
      const parsed = SignalOfferPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) return;
      if (!roomManager.arePeersInSameRoom(socket.id, parsed.data.targetPeerId)) {
        socketLog.warn('Blocked cross-room signal:answer', { fromPeerId: socket.id });
        return;
      }
      io.to(parsed.data.targetPeerId).emit('signal:answer', {
        fromPeerId: socket.id,
        sdp: parsed.data.sdp,
      });
    });

    socket.on('signal:ice', (rawPayload: unknown) => {
      const parsed = SignalIcePayloadSchema.safeParse(rawPayload);
      if (!parsed.success) return;
      if (!roomManager.arePeersInSameRoom(socket.id, parsed.data.targetPeerId)) return;
      io.to(parsed.data.targetPeerId).emit('signal:ice', {
        fromPeerId: socket.id,
        candidate: parsed.data.candidate,
      });
    });

    // Strictly encrypted ciphertext fallback relay (only invoked when P2P ICE cannot establish)
    socket.on('relay:ciphertext', (rawPayload: unknown, ack?: unknown) => {
      const parsed = RelayCiphertextPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        socketLog.warn('Invalid relay:ciphertext payload', { fromPeerId: socket.id });
        safeAck(ack, { ok: false });
        return;
      }
      if (!roomManager.arePeersInSameRoom(socket.id, parsed.data.targetPeerId)) {
        socketLog.warn('Blocked unauthorized relay:ciphertext', { fromPeerId: socket.id });
        safeAck(ack, { ok: false });
        return;
      }
      io.to(parsed.data.targetPeerId).emit('relay:ciphertext', {
        fromPeerId: socket.id,
        kind: parsed.data.kind,
        data: parsed.data.data,
      });
      safeAck(ack, { ok: true });
    });

    socket.on('disconnect', (reason) => {
      socketLog.info('Peer disconnected', { peerId: socket.id, reason });
      handleEasyShareLeave();
      handleLeave();
    });
  });

  return () => {
    clearInterval(sweepTimer);
  };
}
