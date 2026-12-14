import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomManager, generateSecureRoomCode, hashNetworkAddress } from './roomManager';
import {
  CreateRoomPayloadSchema,
  JoinRoomPayloadSchema,
  RoomCodeSchema,
} from '../types/signaling';

const sampleJwk = {
  kty: 'EC' as const,
  crv: 'P-256' as const,
  x: 'f83OJ3D2xF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU',
  y: 'x_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0',
};
const sampleFp = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';

test('generateSecureRoomCode uses unambiguous Crockford Base32 characters only', () => {
  for (let i = 0; i < 50; i++) {
    const code = generateSecureRoomCode(6);
    assert.equal(code.length, 6);
    assert.match(code, /^[A-HJ-NP-TV-Z2-9]{6}$/);
    assert.equal(/[01OIL]/.test(code), false);
  }
});

test('Zod RoomCodeSchema normalizes formatted codes and rejects invalid characters', () => {
  const parsed = RoomCodeSchema.parse('ab2-cd9');
  assert.equal(parsed, 'AB2CD9');
  assert.throws(() => RoomCodeSchema.parse('000-111'));
  assert.throws(() => RoomCodeSchema.parse('ABC'));
});

test('RoomManager requires auth for unknown devices and auto-connects already-approved trusted devices', () => {
  const mgr = new RoomManager({ sessionTtlMs: 60_000, maxPeersPerRoom: 4 });
  const net = hashNetworkAddress('192.168.1.50');

  const room = mgr.createRoom({
    hostId: 'socket-host',
    deviceId: 'dev_host_000001',
    deviceName: 'MacBook Pro',
    deviceType: 'desktop',
    publicKeyJwk: sampleJwk,
    publicKeyFingerprint: sampleFp,
    networkHash: net,
    requireApproval: true,
    trustedDeviceIds: ['dev_tablet_trusted_01'],
    now: 1000,
  });

  // 1. Unknown mobile device MUST wait for connection approval
  const pendingRes = mgr.joinRoom({
    roomCode: room.code,
    peerId: 'socket-mobile',
    deviceId: 'dev_mobile_new_01',
    deviceName: 'Pixel 9',
    deviceType: 'mobile',
    publicKeyJwk: sampleJwk,
    publicKeyFingerprint: sampleFp,
    now: 1500,
  });
  assert.equal(pendingRes.status, 'pending');

  // Non-host cannot approve
  assert.equal(mgr.approvePeer('socket-mobile', 'socket-mobile', true).ok, false);

  // Host approves & remembers mobile device
  const approved = mgr.approvePeer('socket-host', 'socket-mobile', true, 2000);
  assert.equal(approved.ok, true);
  if (approved.ok) {
    assert.equal(approved.peer.isTrusted, true);
    assert.equal(approved.room.peers.length, 2);
  }

  // 2. Already-trusted tablet connects directly with ZERO approval prompt!
  const directJoin = mgr.joinRoom({
    roomCode: room.code,
    peerId: 'socket-tablet',
    deviceId: 'dev_tablet_trusted_01',
    deviceName: 'iPad Air',
    deviceType: 'tablet',
    publicKeyJwk: sampleJwk,
    publicKeyFingerprint: sampleFp,
    now: 2500,
  });
  assert.equal(directJoin.status, 'joined');
  if (directJoin.status === 'joined') {
    assert.equal(directJoin.autoApproved, true);
    assert.equal(directJoin.peer.isTrusted, true);
  }

  // 3. Previously approved mobile leaves and rejoins -> connects directly without re-auth!
  mgr.leavePeer('socket-mobile');
  const rejoin = mgr.joinRoom({
    roomCode: room.code,
    peerId: 'socket-mobile-2',
    deviceId: 'dev_mobile_new_01',
    deviceName: 'Pixel 9',
    deviceType: 'mobile',
    publicKeyJwk: sampleJwk,
    publicKeyFingerprint: sampleFp,
    now: 3000,
  });
  assert.equal(rejoin.status, 'joined');
  if (rejoin.status === 'joined') {
    assert.equal(rejoin.autoApproved, true);
  }

  // 4. Revoking trust causes subsequent join to ask for authorization again
  mgr.updateTrustedDevices('socket-host', []);
  mgr.leavePeer('socket-mobile-2');
  const afterRevoke = mgr.joinRoom({
    roomCode: room.code,
    peerId: 'socket-mobile-3',
    deviceId: 'dev_mobile_new_01',
    deviceName: 'Pixel 9',
    deviceType: 'mobile',
    publicKeyJwk: sampleJwk,
    publicKeyFingerprint: sampleFp,
    now: 3500,
  });
  assert.equal(afterRevoke.status, 'pending');

  // Room expiration sweep
  const expired = mgr.sweepExpiredRooms(70_000);
  assert.equal(expired.length, 1);
  assert.equal(mgr.getActiveRoomCount(), 0);
});

test('RoomManager enforces join rate limits and validates Zod payloads', () => {
  const mgr = new RoomManager({ joinRateLimitMaxAttempts: 2, joinRateLimitWindowMs: 10_000 });
  assert.equal(mgr.checkRateLimit('ip1', 100).allowed, true);
  assert.equal(mgr.checkRateLimit('ip1', 200).allowed, true);
  const blocked = mgr.checkRateLimit('ip1', 300);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterMs > 0);

  const validCreate = CreateRoomPayloadSchema.safeParse({
    deviceId: 'dev_studio_123456',
    deviceName: 'Studio Desktop',
    deviceType: 'desktop',
    publicKeyJwk: sampleJwk,
    publicKeyFingerprint: sampleFp,
  });
  assert.equal(validCreate.success, true);

  const invalidJoin = JoinRoomPayloadSchema.safeParse({
    roomCode: 'INVALID_TOO_LONG',
    deviceId: 'short',
    deviceName: '',
    deviceType: 'desktop',
    publicKeyJwk: sampleJwk,
    publicKeyFingerprint: 'bad',
  });
  assert.equal(invalidJoin.success, false);
});
