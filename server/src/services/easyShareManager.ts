import crypto from 'node:crypto';
import type { DeviceType } from '../types/signaling';

export interface EasyShareFileSummary {
  name: string;
  size: number;
  mimeType: string;
}

export interface EasySharePeer {
  socketId: string;
  deviceId: string;
  tabInstanceId?: string;
  deviceName: string;
  deviceType: DeviceType;
  networkHash: string;
  waveGroup: string | null;
  visible: boolean;
  joinedAt: number;
  lastPingAt: number;
}

export interface PublicEasySharePeer {
  socketId: string;
  deviceId: string;
  deviceName: string;
  deviceType: DeviceType;
  sameNetwork: boolean;
  sameWaveGroup: boolean;
  joinedAt: number;
}

export interface PendingEasyShareRequest {
  requestId: string;
  fromSocketId: string;
  fromDeviceName: string;
  fromDeviceType: DeviceType;
  targetSocketId: string;
  roomCode: string;
  joinToken: string;
  files: EasyShareFileSummary[];
  totalBytes: number;
  createdAt: number;
  expiresAt: number;
}

export interface PublicEasyShareIncomingRequest {
  requestId: string;
  fromSocketId: string;
  fromDeviceName: string;
  fromDeviceType: DeviceType;
  files: EasyShareFileSummary[];
  totalBytes: number;
  createdAt: number;
  expiresAt: number;
}

export function normalizeWaveGroup(raw?: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  return cleaned.length >= 4 ? cleaned : null;
}

export class EasyShareManager {
  private readonly peers = new Map<string, EasySharePeer>();
  private readonly requests = new Map<string, PendingEasyShareRequest>();
  private readonly requestTtlMs: number;

  constructor(options: { requestTtlMs?: number } = {}) {
    this.requestTtlMs = options.requestTtlMs ?? 90_000;
  }

  announcePeer(params: {
    socketId: string;
    deviceId: string;
    tabInstanceId?: string;
    deviceName: string;
    deviceType: DeviceType;
    networkHash: string;
    visible?: boolean;
    waveGroup?: string | null;
    now?: number;
  }): { peer: EasySharePeer; affectedSocketIds: string[] } {
    const now = params.now ?? Date.now();
    const prev = this.peers.get(params.socketId);
    const affected = new Set<string>(prev ? this.getMatchingSocketIds(prev) : []);

    // If this same browser tab reconnected with a new socketId before the old socket timed out,
    // immediately evict the stale socket entry so the user never sees a ghost copy of themselves.
    if (params.tabInstanceId) {
      for (const [existingSocketId, existingPeer] of this.peers.entries()) {
        if (
          existingSocketId !== params.socketId &&
          existingPeer.deviceId === params.deviceId &&
          existingPeer.tabInstanceId === params.tabInstanceId
        ) {
          for (const id of this.getMatchingSocketIds(existingPeer)) {
            affected.add(id);
          }
          this.peers.delete(existingSocketId);
        }
      }
    }

    const peer: EasySharePeer = {
      socketId: params.socketId,
      deviceId: params.deviceId,
      tabInstanceId: params.tabInstanceId,
      deviceName: params.deviceName,
      deviceType: params.deviceType,
      networkHash: params.networkHash,
      waveGroup: normalizeWaveGroup(params.waveGroup),
      visible: params.visible ?? true,
      joinedAt: prev?.joinedAt ?? now,
      lastPingAt: now,
    };

    this.peers.set(params.socketId, peer);
    for (const id of this.getMatchingSocketIds(peer)) {
      affected.add(id);
    }
    affected.add(params.socketId);
    return { peer, affectedSocketIds: Array.from(affected) };
  }

  removePeer(socketId: string): {
    removed: boolean;
    affectedSocketIds: string[];
    cancelledRequests: PendingEasyShareRequest[];
  } {
    const existing = this.peers.get(socketId);
    const cancelledRequests: PendingEasyShareRequest[] = [];

    for (const [reqId, req] of this.requests.entries()) {
      if (req.fromSocketId === socketId || req.targetSocketId === socketId) {
        cancelledRequests.push(req);
        this.requests.delete(reqId);
      }
    }

    if (!existing) {
      return { removed: false, affectedSocketIds: [], cancelledRequests };
    }

    const affectedSocketIds = this.getMatchingSocketIds(existing);
    this.peers.delete(socketId);
    return { removed: true, affectedSocketIds, cancelledRequests };
  }

  getPeer(socketId: string): EasySharePeer | undefined {
    return this.peers.get(socketId);
  }

  canPeersDiscover(peerA: EasySharePeer, peerB: EasySharePeer): boolean {
    if (peerA.socketId === peerB.socketId) return false;
    if (!peerB.visible) return false;
    const sameNetwork = peerA.networkHash === peerB.networkHash;
    const sameWaveGroup = Boolean(peerA.waveGroup && peerA.waveGroup === peerB.waveGroup);
    return sameNetwork || sameWaveGroup;
  }

  getNearbyPeersFor(socketId: string): PublicEasySharePeer[] {
    const self = this.peers.get(socketId);
    if (!self) return [];

    const matches: PublicEasySharePeer[] = [];
    for (const candidate of this.peers.values()) {
      if (!this.canPeersDiscover(self, candidate)) continue;
      matches.push({
        socketId: candidate.socketId,
        deviceId: candidate.deviceId,
        deviceName: candidate.deviceName,
        deviceType: candidate.deviceType,
        sameNetwork: self.networkHash === candidate.networkHash,
        sameWaveGroup: Boolean(self.waveGroup && self.waveGroup === candidate.waveGroup),
        joinedAt: candidate.joinedAt,
      });
    }

    matches.sort((a, b) => a.joinedAt - b.joinedAt || a.socketId.localeCompare(b.socketId));
    return matches.slice(0, 12);
  }

  createTransferRequest(params: {
    fromSocketId: string;
    targetSocketId: string;
    roomCode: string;
    joinToken: string;
    files: EasyShareFileSummary[];
    now?: number;
  }):
    | { ok: true; request: PendingEasyShareRequest; publicRequest: PublicEasyShareIncomingRequest }
    | { ok: false; code: string; message: string } {
    const now = params.now ?? Date.now();
    const sender = this.peers.get(params.fromSocketId);
    const target = this.peers.get(params.targetSocketId);

    if (!sender) {
      return {
        ok: false,
        code: 'SENDER_NOT_ACTIVE',
        message: 'Join Easy Share radar before sending files.',
      };
    }

    if (!target || !this.canPeersDiscover(sender, target)) {
      return {
        ok: false,
        code: 'TARGET_UNAVAILABLE',
        message: 'That device is no longer visible on the Easy Share radar.',
      };
    }

    if (params.files.length === 0) {
      return {
        ok: false,
        code: 'NO_FILES',
        message: 'Select at least one file to send.',
      };
    }

    const totalBytes = params.files.reduce((sum, f) => sum + Math.max(0, f.size), 0);
    const requestId = `esr_${crypto.randomBytes(8).toString('hex')}`;

    const request: PendingEasyShareRequest = {
      requestId,
      fromSocketId: sender.socketId,
      fromDeviceName: sender.deviceName,
      fromDeviceType: sender.deviceType,
      targetSocketId: target.socketId,
      roomCode: params.roomCode,
      joinToken: params.joinToken,
      files: params.files.slice(0, 50),
      totalBytes,
      createdAt: now,
      expiresAt: now + this.requestTtlMs,
    };

    this.requests.set(requestId, request);

    const publicRequest: PublicEasyShareIncomingRequest = {
      requestId: request.requestId,
      fromSocketId: request.fromSocketId,
      fromDeviceName: request.fromDeviceName,
      fromDeviceType: request.fromDeviceType,
      files: request.files,
      totalBytes: request.totalBytes,
      createdAt: request.createdAt,
      expiresAt: request.expiresAt,
    };

    return { ok: true, request, publicRequest };
  }

  acceptTransferRequest(
    requestId: string,
    receiverSocketId: string,
    now = Date.now()
  ): { ok: true; request: PendingEasyShareRequest } | { ok: false; message: string } {
    const req = this.requests.get(requestId);
    if (!req) {
      return { ok: false, message: 'This transfer request has expired or was cancelled.' };
    }
    if (req.targetSocketId !== receiverSocketId) {
      return { ok: false, message: 'Only the recipient device can accept this transfer.' };
    }
    this.requests.delete(requestId);
    if (now >= req.expiresAt) {
      return { ok: false, message: 'This transfer request expired.' };
    }
    return { ok: true, request: req };
  }

  declineTransferRequest(
    requestId: string,
    receiverSocketId: string
  ): { ok: true; request: PendingEasyShareRequest } | { ok: false; message: string } {
    const req = this.requests.get(requestId);
    if (!req) {
      return { ok: false, message: 'Transfer request no longer active.' };
    }
    if (req.targetSocketId !== receiverSocketId && req.fromSocketId !== receiverSocketId) {
      return { ok: false, message: 'Unauthorized to decline this request.' };
    }
    this.requests.delete(requestId);
    return { ok: true, request: req };
  }

  sweepExpiredRequests(now = Date.now()): PendingEasyShareRequest[] {
    const expired: PendingEasyShareRequest[] = [];
    for (const [reqId, req] of this.requests.entries()) {
      if (now >= req.expiresAt) {
        expired.push(req);
        this.requests.delete(reqId);
      }
    }
    return expired;
  }

  getActivePeerCount(): number {
    return this.peers.size;
  }

  private getMatchingSocketIds(peer: EasySharePeer): string[] {
    const matching: string[] = [];
    for (const other of this.peers.values()) {
      if (other.socketId === peer.socketId) continue;
      const sameNet = other.networkHash === peer.networkHash;
      const sameGroup = Boolean(peer.waveGroup && other.waveGroup === peer.waveGroup);
      if (sameNet || sameGroup) {
        matching.push(other.socketId);
      }
    }
    return matching;
  }
}
