import crypto from 'node:crypto';
import type {
  DeviceType,
  NearbyRoomInfo,
  PeerInfo,
  PendingPeerInfo,
  PublicKeyJwk,
  RoomSnapshot,
} from '../types/signaling';

const CROCKFORD_ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';

interface InternalPendingPeer extends PendingPeerInfo {
  publicKeyJwk: PublicKeyJwk;
}

interface InternalRoom {
  code: string;
  joinToken: string;
  hostId: string;
  networkHash: string;
  createdAt: number;
  expiresAt: number;
  requireApproval: boolean;
  discoverableOnNetwork: boolean;
  trustedDeviceIds: Set<string>;
  peers: Map<string, PeerInfo>;
  pendingPeers: Map<string, InternalPendingPeer>;
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

export interface RoomManagerOptions {
  sessionTtlMs?: number;
  maxPeersPerRoom?: number;
  joinRateLimitWindowMs?: number;
  joinRateLimitMaxAttempts?: number;
}

export function generateSecureRoomCode(length = 6): string {
  const bytes = crypto.randomBytes(length * 2);
  let code = '';
  for (let i = 0; i < bytes.length && code.length < length; i++) {
    const idx = bytes[i] % CROCKFORD_ALPHABET.length;
    code += CROCKFORD_ALPHABET[idx];
  }
  return code;
}

export function normalizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function hashNetworkAddress(rawIp: string): string {
  const normalized = rawIp.replace(/^::ffff:/, '').trim() || 'local';
  return crypto.createHash('sha256').update(`sharex-net:${normalized}`).digest('hex').slice(0, 16);
}

export class RoomManager {
  private readonly rooms = new Map<string, InternalRoom>();
  private readonly peerToRoom = new Map<string, string>();
  private readonly pendingPeerToRoom = new Map<string, string>();
  private readonly rateLimits = new Map<string, RateLimitBucket>();

  private readonly sessionTtlMs: number;
  private readonly maxPeersPerRoom: number;
  private readonly joinRateLimitWindowMs: number;
  private readonly joinRateLimitMaxAttempts: number;

  constructor(options: RoomManagerOptions = {}) {
    this.sessionTtlMs = options.sessionTtlMs ?? 60 * 60 * 1000;
    this.maxPeersPerRoom = options.maxPeersPerRoom ?? 8;
    this.joinRateLimitWindowMs = options.joinRateLimitWindowMs ?? 60 * 1000;
    this.joinRateLimitMaxAttempts = options.joinRateLimitMaxAttempts ?? 20;
  }

  checkRateLimit(key: string, now = Date.now()): { allowed: boolean; retryAfterMs: number } {
    const existing = this.rateLimits.get(key);
    if (!existing || now >= existing.resetAt) {
      this.rateLimits.set(key, { count: 1, resetAt: now + this.joinRateLimitWindowMs });
      return { allowed: true, retryAfterMs: 0 };
    }
    if (existing.count >= this.joinRateLimitMaxAttempts) {
      return { allowed: false, retryAfterMs: Math.max(0, existing.resetAt - now) };
    }
    existing.count += 1;
    return { allowed: true, retryAfterMs: 0 };
  }

  createRoom(params: {
    hostId: string;
    deviceId: string;
    deviceName: string;
    deviceType: DeviceType;
    publicKeyJwk: PublicKeyJwk;
    publicKeyFingerprint: string;
    networkHash: string;
    requireApproval?: boolean;
    discoverableOnNetwork?: boolean;
    trustedDeviceIds?: string[];
    now?: number;
  }): RoomSnapshot {
    const now = params.now ?? Date.now();
    this.leavePeer(params.hostId);

    let code = generateSecureRoomCode(6);
    while (this.rooms.has(code)) {
      code = generateSecureRoomCode(6);
    }

    const joinToken = crypto.randomBytes(16).toString('base64url');
    const hostPeer: PeerInfo = {
      id: params.hostId,
      deviceId: params.deviceId,
      deviceName: params.deviceName,
      deviceType: params.deviceType,
      isHost: true,
      isTrusted: true,
      connectedAt: now,
      publicKeyJwk: params.publicKeyJwk,
      publicKeyFingerprint: params.publicKeyFingerprint,
    };

    const room: InternalRoom = {
      code,
      joinToken,
      hostId: params.hostId,
      networkHash: params.networkHash,
      createdAt: now,
      expiresAt: now + this.sessionTtlMs,
      requireApproval: params.requireApproval ?? true,
      discoverableOnNetwork: params.discoverableOnNetwork ?? true,
      trustedDeviceIds: new Set(params.trustedDeviceIds ?? []),
      peers: new Map([[params.hostId, hostPeer]]),
      pendingPeers: new Map(),
    };

    this.rooms.set(code, room);
    this.peerToRoom.set(params.hostId, code);
    return this.toSnapshot(room);
  }

  joinRoom(params: {
    roomCode: string;
    peerId: string;
    deviceId: string;
    joinToken?: string;
    deviceName: string;
    deviceType: DeviceType;
    publicKeyJwk: PublicKeyJwk;
    publicKeyFingerprint: string;
    now?: number;
  }):
    | { status: 'joined'; room: RoomSnapshot; peer: PeerInfo; autoApproved: boolean }
    | { status: 'pending'; roomCode: string; hostId: string; pendingPeer: PendingPeerInfo; room: RoomSnapshot }
    | { status: 'error'; code: string; message: string } {
    const now = params.now ?? Date.now();
    const code = normalizeRoomCode(params.roomCode);
    const room = this.rooms.get(code);

    if (!room) {
      return {
        status: 'error',
        code: 'ROOM_NOT_FOUND',
        message: 'Room not found. Check the 6-character code or ask the host for a fresh link.',
      };
    }

    if (now >= room.expiresAt) {
      this.deleteRoomInternal(code);
      return {
        status: 'error',
        code: 'ROOM_EXPIRED',
        message: 'This transfer session has expired. Ask the host to start a new room.',
      };
    }

    if (room.peers.has(params.peerId)) {
      const existingPeer = room.peers.get(params.peerId)!;
      return { status: 'joined', room: this.toSnapshot(room), peer: existingPeer, autoApproved: true };
    }

    if (room.peers.size >= this.maxPeersPerRoom) {
      return {
        status: 'error',
        code: 'ROOM_FULL',
        message: `This room has reached its ${this.maxPeersPerRoom}-device limit.`,
      };
    }

    this.leavePeer(params.peerId);

    const isTrustedDevice = room.trustedDeviceIds.has(params.deviceId);
    const hasValidToken = Boolean(
      params.joinToken &&
        params.joinToken.length === room.joinToken.length &&
        crypto.timingSafeEqual(Buffer.from(params.joinToken), Buffer.from(room.joinToken))
    );

    // Trusted devices ALWAYS connect directly without re-authorization.
    // Untrusted devices require host authorization whenever requireApproval is enabled (unless explicitly bypassed).
    if (room.requireApproval && !isTrustedDevice) {
      // Even when joining via link/QR, untrusted devices still ask for connection auth once so host confirms & remembers them!
      // If requireApproval is turned off by the host, anyone with the code/token connects directly.
      void hasValidToken;
      const pendingPeer: InternalPendingPeer = {
        id: params.peerId,
        deviceId: params.deviceId,
        deviceName: params.deviceName,
        deviceType: params.deviceType,
        requestedAt: now,
        publicKeyJwk: params.publicKeyJwk,
        publicKeyFingerprint: params.publicKeyFingerprint,
      };
      room.pendingPeers.set(params.peerId, pendingPeer);
      this.pendingPeerToRoom.set(params.peerId, code);
      return {
        status: 'pending',
        roomCode: code,
        hostId: room.hostId,
        room: this.toSnapshot(room),
        pendingPeer: {
          id: pendingPeer.id,
          deviceId: pendingPeer.deviceId,
          deviceName: pendingPeer.deviceName,
          deviceType: pendingPeer.deviceType,
          requestedAt: pendingPeer.requestedAt,
          publicKeyFingerprint: pendingPeer.publicKeyFingerprint,
        },
      };
    }

    const peer: PeerInfo = {
      id: params.peerId,
      deviceId: params.deviceId,
      deviceName: params.deviceName,
      deviceType: params.deviceType,
      isHost: false,
      isTrusted: isTrustedDevice,
      connectedAt: now,
      publicKeyJwk: params.publicKeyJwk,
      publicKeyFingerprint: params.publicKeyFingerprint,
    };

    room.peers.set(params.peerId, peer);
    this.peerToRoom.set(params.peerId, code);

    return {
      status: 'joined',
      room: this.toSnapshot(room),
      peer,
      autoApproved: isTrustedDevice,
    };
  }

  approvePeer(
    hostId: string,
    targetPeerId: string,
    rememberDevice = true,
    now = Date.now()
  ): { ok: true; room: RoomSnapshot; peer: PeerInfo } | { ok: false; message: string } {
    const code = this.peerToRoom.get(hostId);
    if (!code) return { ok: false, message: 'You are not in an active room.' };
    const room = this.rooms.get(code);
    if (!room || room.hostId !== hostId) {
      return { ok: false, message: 'Only the room host can approve devices.' };
    }
    const pending = room.pendingPeers.get(targetPeerId);
    if (!pending) return { ok: false, message: 'Pending request no longer exists.' };

    if (room.peers.size >= this.maxPeersPerRoom) {
      return { ok: false, message: 'Room is at maximum capacity.' };
    }

    room.pendingPeers.delete(targetPeerId);
    this.pendingPeerToRoom.delete(targetPeerId);

    if (rememberDevice) {
      room.trustedDeviceIds.add(pending.deviceId);
    }

    const peer: PeerInfo = {
      id: pending.id,
      deviceId: pending.deviceId,
      deviceName: pending.deviceName,
      deviceType: pending.deviceType,
      isHost: false,
      isTrusted: rememberDevice,
      connectedAt: now,
      publicKeyJwk: pending.publicKeyJwk,
      publicKeyFingerprint: pending.publicKeyFingerprint,
    };

    room.peers.set(peer.id, peer);
    this.peerToRoom.set(peer.id, code);
    return { ok: true, room: this.toSnapshot(room), peer };
  }

  updateTrustedDevices(
    hostId: string,
    trustedDeviceIds: string[]
  ): { ok: true; room: RoomSnapshot } | { ok: false; message: string } {
    const code = this.peerToRoom.get(hostId);
    if (!code) return { ok: false, message: 'Not in a room.' };
    const room = this.rooms.get(code);
    if (!room || room.hostId !== hostId) {
      return { ok: false, message: 'Only the host can update trusted devices.' };
    }
    room.trustedDeviceIds = new Set(trustedDeviceIds);
    for (const peer of room.peers.values()) {
      if (!peer.isHost) {
        peer.isTrusted = room.trustedDeviceIds.has(peer.deviceId);
      }
    }
    return { ok: true, room: this.toSnapshot(room) };
  }

  rejectPeer(
    hostId: string,
    targetPeerId: string
  ): { ok: true; room: RoomSnapshot } | { ok: false; message: string } {
    const code = this.peerToRoom.get(hostId);
    if (!code) return { ok: false, message: 'Not in a room.' };
    const room = this.rooms.get(code);
    if (!room || room.hostId !== hostId) {
      return { ok: false, message: 'Only the host can reject requests.' };
    }
    room.pendingPeers.delete(targetPeerId);
    this.pendingPeerToRoom.delete(targetPeerId);
    return { ok: true, room: this.toSnapshot(room) };
  }

  kickPeer(
    hostId: string,
    targetPeerId: string
  ): { ok: true; room: RoomSnapshot; kickedPeerId: string } | { ok: false; message: string } {
    const code = this.peerToRoom.get(hostId);
    if (!code) return { ok: false, message: 'Not in a room.' };
    const room = this.rooms.get(code);
    if (!room || room.hostId !== hostId) {
      return { ok: false, message: 'Only the host can disconnect other devices.' };
    }
    if (targetPeerId === hostId) {
      return { ok: false, message: 'Use End Session to close the room.' };
    }
    if (!room.peers.has(targetPeerId)) {
      return { ok: false, message: 'Device is no longer connected.' };
    }

    room.peers.delete(targetPeerId);
    this.peerToRoom.delete(targetPeerId);
    return { ok: true, room: this.toSnapshot(room), kickedPeerId: targetPeerId };
  }

  renamePeer(
    peerId: string,
    newName: string
  ): { ok: true; room: RoomSnapshot; peer: PeerInfo } | { ok: false; message: string } {
    const code = this.peerToRoom.get(peerId);
    if (!code) return { ok: false, message: 'Not in an active room.' };
    const room = this.rooms.get(code);
    if (!room) return { ok: false, message: 'Room not found.' };
    const peer = room.peers.get(peerId);
    if (!peer) return { ok: false, message: 'Device not found.' };

    peer.deviceName = newName;
    return { ok: true, room: this.toSnapshot(room), peer };
  }

  updateRoomSettings(
    hostId: string,
    settings: { requireApproval?: boolean; discoverableOnNetwork?: boolean }
  ): { ok: true; room: RoomSnapshot } | { ok: false; message: string } {
    const code = this.peerToRoom.get(hostId);
    if (!code) return { ok: false, message: 'Not in a room.' };
    const room = this.rooms.get(code);
    if (!room || room.hostId !== hostId) {
      return { ok: false, message: 'Only the host can change room settings.' };
    }
    if (typeof settings.requireApproval === 'boolean') {
      room.requireApproval = settings.requireApproval;
    }
    if (typeof settings.discoverableOnNetwork === 'boolean') {
      room.discoverableOnNetwork = settings.discoverableOnNetwork;
    }
    return { ok: true, room: this.toSnapshot(room) };
  }

  endRoom(
    hostId: string
  ): { ok: true; code: string; affectedPeerIds: string[] } | { ok: false; message: string } {
    const code = this.peerToRoom.get(hostId);
    if (!code) return { ok: false, message: 'Not in a room.' };
    const room = this.rooms.get(code);
    if (!room || room.hostId !== hostId) {
      return { ok: false, message: 'Only the host can end the session.' };
    }

    const affectedPeerIds = [
      ...Array.from(room.peers.keys()),
      ...Array.from(room.pendingPeers.keys()),
    ];
    this.deleteRoomInternal(code);
    return { ok: true, code, affectedPeerIds };
  }

  leavePeer(peerId: string): {
    roomCode?: string;
    roomEnded?: boolean;
    room?: RoomSnapshot;
    affectedPeerIds?: string[];
    wasPending?: boolean;
  } {
    const pendingCode = this.pendingPeerToRoom.get(peerId);
    if (pendingCode) {
      this.pendingPeerToRoom.delete(peerId);
      const pendingRoom = this.rooms.get(pendingCode);
      if (pendingRoom) {
        pendingRoom.pendingPeers.delete(peerId);
        return { roomCode: pendingCode, room: this.toSnapshot(pendingRoom), wasPending: true };
      }
      return { roomCode: pendingCode, wasPending: true };
    }

    const code = this.peerToRoom.get(peerId);
    if (!code) return {};
    this.peerToRoom.delete(peerId);

    const room = this.rooms.get(code);
    if (!room) return { roomCode: code };

    room.peers.delete(peerId);

    if (room.peers.size === 0) {
      const pendingIds = Array.from(room.pendingPeers.keys());
      this.deleteRoomInternal(code);
      return { roomCode: code, roomEnded: true, affectedPeerIds: pendingIds };
    }

    if (room.hostId === peerId) {
      const nextHost = Array.from(room.peers.values()).sort(
        (a, b) => a.connectedAt - b.connectedAt
      )[0];
      if (nextHost) {
        nextHost.isHost = true;
        room.hostId = nextHost.id;
      }
    }

    return { roomCode: code, roomEnded: false, room: this.toSnapshot(room) };
  }

  arePeersInSameRoom(peerA: string, peerB: string): boolean {
    const roomA = this.peerToRoom.get(peerA);
    if (!roomA) return false;
    return roomA === this.peerToRoom.get(peerB);
  }

  getRoomCodeForPeer(peerId: string): string | undefined {
    return this.peerToRoom.get(peerId);
  }

  getRoomStatus(
    rawCode: string,
    now = Date.now()
  ): { exists: boolean; expired?: boolean; peerCount?: number; requireApproval?: boolean; expiresAt?: number } {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) return { exists: false };
    if (now >= room.expiresAt) {
      this.deleteRoomInternal(code);
      return { exists: false, expired: true };
    }
    return {
      exists: true,
      peerCount: room.peers.size,
      requireApproval: room.requireApproval,
      expiresAt: room.expiresAt,
    };
  }

  getNearbyRooms(networkHash: string, excludePeerId?: string, now = Date.now()): NearbyRoomInfo[] {
    const results: NearbyRoomInfo[] = [];
    for (const room of this.rooms.values()) {
      if (now >= room.expiresAt) continue;
      if (!room.discoverableOnNetwork) continue;
      if (room.networkHash !== networkHash) continue;
      if (excludePeerId && room.peers.has(excludePeerId)) continue;
      const host = room.peers.get(room.hostId);
      if (!host) continue;
      results.push({
        code: room.code,
        hostDeviceName: host.deviceName,
        hostDeviceType: host.deviceType,
        peerCount: room.peers.size,
        requireApproval: room.requireApproval,
      });
    }
    return results.slice(0, 6);
  }

  sweepExpiredRooms(now = Date.now()): Array<{ code: string; affectedPeerIds: string[] }> {
    const expired: Array<{ code: string; affectedPeerIds: string[] }> = [];
    for (const [code, room] of this.rooms.entries()) {
      if (now >= room.expiresAt) {
        const affectedPeerIds = [
          ...Array.from(room.peers.keys()),
          ...Array.from(room.pendingPeers.keys()),
        ];
        this.deleteRoomInternal(code);
        expired.push({ code, affectedPeerIds });
      }
    }
    for (const [key, bucket] of this.rateLimits.entries()) {
      if (now >= bucket.resetAt) {
        this.rateLimits.delete(key);
      }
    }
    return expired;
  }

  getActiveRoomCount(): number {
    return this.rooms.size;
  }

  private deleteRoomInternal(code: string): void {
    const room = this.rooms.get(code);
    if (!room) return;
    for (const peerId of room.peers.keys()) {
      this.peerToRoom.delete(peerId);
    }
    for (const pendingId of room.pendingPeers.keys()) {
      this.pendingPeerToRoom.delete(pendingId);
    }
    this.rooms.delete(code);
  }

  private toSnapshot(room: InternalRoom): RoomSnapshot {
    return {
      code: room.code,
      joinToken: room.joinToken,
      hostId: room.hostId,
      createdAt: room.createdAt,
      expiresAt: room.expiresAt,
      requireApproval: room.requireApproval,
      discoverableOnNetwork: room.discoverableOnNetwork,
      peers: Array.from(room.peers.values()),
      pendingPeers: Array.from(room.pendingPeers.values()).map((p) => ({
        id: p.id,
        deviceId: p.deviceId,
        deviceName: p.deviceName,
        deviceType: p.deviceType,
        requestedAt: p.requestedAt,
        publicKeyFingerprint: p.publicKeyFingerprint,
      })),
    };
  }
}
