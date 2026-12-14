import type { Server as SocketIOServer, Socket } from 'socket.io';
import {
  CreateRoomPayloadSchema,
  JoinRoomPayloadSchema,
  PeerActionPayloadSchema,
  RelayCiphertextPayloadSchema,
  RenameDevicePayloadSchema,
  RoomSettingsPayloadSchema,
  SignalIcePayloadSchema,
  SignalOfferPayloadSchema,
  UpdateTrustedPayloadSchema,
} from '../types/signaling';
import { RoomManager, hashNetworkAddress } from '../services/roomManager';
import type { RedisBackendLayer } from '../services/redisStore';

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
  // Periodic expiration sweep every 30s
  const sweepTimer = setInterval(() => {
    const expired = roomManager.sweepExpiredRooms();
    for (const item of expired) {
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
  }, 30_000);

  io.on('connection', (socket) => {
    const clientIp = getSocketIp(socket);
    const networkHash = hashNetworkAddress(clientIp);

    socket.on('nearby:discover', (_payload: unknown, ack?: unknown) => {
      const rooms = roomManager.getNearbyRooms(networkHash, socket.id);
      safeAck(ack, { ok: true, rooms });
    });

    socket.on('room:create', (rawPayload: unknown, ack?: unknown) => {
      const parsed = CreateRoomPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(ack, {
          ok: false,
          code: 'INVALID_PAYLOAD',
          message: parsed.error.issues[0]?.message || 'Invalid create room payload.',
        });
        return;
      }

      const prevRoom = roomManager.getRoomCodeForPeer(socket.id);
      if (prevRoom) {
        socket.leave(prevRoom);
      }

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
      safeAck(ack, { ok: true, room: snapshot, selfPeerId: socket.id });
    });

    socket.on('room:join', (rawPayload: unknown, ack?: unknown) => {
      const rate = roomManager.checkRateLimit(`join:${networkHash}`);
      if (!rate.allowed) {
        safeAck(ack, {
          ok: false,
          code: 'RATE_LIMITED',
          message: 'Too many join attempts. Please wait a moment and try again.',
        });
        return;
      }

      const parsed = JoinRoomPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(ack, {
          ok: false,
          code: 'INVALID_PAYLOAD',
          message: parsed.error.issues[0]?.message || 'Please enter a valid 6-character room code.',
        });
        return;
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
        safeAck(ack, { ok: false, code: result.code, message: result.message });
        return;
      }

      if (result.status === 'pending') {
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
      io.to(res.room.code).emit('room:updated', { room: res.room });
      io.to(res.room.code).emit('room:peer-left', { peerId: res.kickedPeerId });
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
      io.to(res.room.code).emit('room:updated', { room: res.room });
      safeAck(ack, { ok: true, room: res.room });
    });

    socket.on('room:end', (_payload: unknown, ack?: unknown) => {
      const res = roomManager.endRoom(socket.id);
      if (!res.ok) {
        safeAck(ack, { ok: false, message: res.message });
        return;
      }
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
      if (!roomManager.arePeersInSameRoom(socket.id, parsed.data.targetPeerId)) return;
      io.to(parsed.data.targetPeerId).emit('signal:offer', {
        fromPeerId: socket.id,
        sdp: parsed.data.sdp,
      });
    });

    socket.on('signal:answer', (rawPayload: unknown) => {
      const parsed = SignalOfferPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) return;
      if (!roomManager.arePeersInSameRoom(socket.id, parsed.data.targetPeerId)) return;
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
        safeAck(ack, { ok: false });
        return;
      }
      if (!roomManager.arePeersInSameRoom(socket.id, parsed.data.targetPeerId)) {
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

    const handleLeave = () => {
      const left = roomManager.leavePeer(socket.id);
      if (!left.roomCode) return;
      socket.leave(left.roomCode);

      if (left.roomEnded) {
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
        void redisBackend?.cacheRoomSnapshot(left.room);
        io.to(left.roomCode).emit('room:updated', { room: left.room });
        if (!left.wasPending) {
          io.to(left.roomCode).emit('room:peer-left', { peerId: socket.id });
        }
      }
    };

    socket.on('disconnect', () => {
      handleLeave();
    });
  });

  return () => {
    clearInterval(sweepTimer);
  };
}
