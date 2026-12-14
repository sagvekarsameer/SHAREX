import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';
import { createSharexServer, matchesAllowedOrigin } from './app';
import { initRedisBackend } from './services/redisStore';
import { formatServerLogLine, sanitizeLogMeta, sanitizeLogString } from './utils/logger';

const SAMPLE_HOST_KEY = {
  kty: 'EC' as const,
  crv: 'P-256' as const,
  x: 'f83OJ3D2xF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU',
  y: 'x_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0',
};

const SAMPLE_PEER_KEY = {
  kty: 'EC' as const,
  crv: 'P-256' as const,
  x: '1b8y2nJ8kF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU',
  y: '9_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0',
};

function emitAck<T = Record<string, unknown>>(
  socket: ClientSocket,
  event: string,
  payload: unknown
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout waiting for ack: ${event}`)), 5000);
    socket.emit(event, payload, (res: T) => {
      clearTimeout(timer);
      resolve(res);
    });
  });
}

function waitForEvent<T = Record<string, unknown>>(
  socket: ClientSocket,
  event: string,
  timeoutMs = 5000
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, onEvent);
      reject(new Error(`Timeout waiting for event: ${event}`));
    }, timeoutMs);
    const onEvent = (data: T) => {
      clearTimeout(timer);
      resolve(data);
    };
    socket.once(event, onEvent);
  });
}

function connectSocket(baseUrl: string): Promise<ClientSocket> {
  return new Promise((resolve, reject) => {
    const s = ioClient(baseUrl, {
      path: '/socket.io',
      transports: ['websocket'],
      reconnection: false,
      timeout: 5000,
    });
    s.once('connect', () => resolve(s));
    s.once('connect_error', (err) => reject(err));
  });
}

describe('Backend CORS Allowlist & Security Unit Checks', () => {
  test('matchesAllowedOrigin validates exact origins, wildcard subdomains, and blocks spoofing', () => {
    assert.equal(
      matchesAllowedOrigin('https://sharex-wine.vercel.app', 'https://*.vercel.app'),
      true
    );
    assert.equal(
      matchesAllowedOrigin('https://sharex-mwwlcrkt0-user.vercel.app/', 'https://*.vercel.app'),
      true
    );
    assert.equal(
      matchesAllowedOrigin('https://sharex.example.com', 'https://sharex.example.com/'),
      true
    );
    // Security: reject domain spoofing & multi-level subdomain bypass
    assert.equal(matchesAllowedOrigin('https://evil-vercel.app', 'https://*.vercel.app'), false);
    assert.equal(
      matchesAllowedOrigin('https://foo.vercel.app.evil.com', 'https://*.vercel.app'),
      false
    );
    assert.equal(matchesAllowedOrigin('http://sharex.vercel.app', 'https://*.vercel.app'), false);
    assert.equal(matchesAllowedOrigin('https://anything.com', ''), false);
  });

  test('server logger redacts Redis URLs, credentials, tokens, and ciphertext safely', () => {
    const redactedRedis = sanitizeLogString(
      'connect failed rediss://default:superSecretPass@redis-123.upstash.io:6379'
    );
    assert.ok(!redactedRedis.includes('superSecretPass'));
    assert.ok(!redactedRedis.includes('upstash.io'));
    assert.ok(redactedRedis.includes('redis://[REDACTED]'));

    const redactedInline = sanitizeLogString('Bearer eyJhbGciOiJIUzI1NiJ9 password=topsecret joinToken=abc999');
    assert.ok(!redactedInline.includes('eyJhbGci'));
    assert.ok(!redactedInline.includes('topsecret'));
    assert.ok(!redactedInline.includes('abc999'));

    const meta = sanitizeLogMeta({
      roomCode: 'ABC123',
      turnCredential: 'secret-turn-pw',
      ciphertext: 'raw-encrypted-bytes',
      redisUrl: 'redis://user:pw@host:6379',
    });
    assert.equal(meta?.roomCode, 'ABC123');
    assert.equal(meta?.turnCredential, '[REDACTED]');
    assert.equal(meta?.ciphertext, '[REDACTED]');
    assert.equal(meta?.redisUrl, '[REDACTED]');

    const line = formatServerLogLine('info', 'room', 'Room created', { roomCode: 'K7P9MX' });
    assert.ok(line.includes('[INFO] [SHAREX:room] Room created'));
    assert.ok(line.includes('K7P9MX'));
  });
});

describe('Backend Full Production Integration (REST API + Socket.IO + Auth + Relay + Redis Fallback)', () => {
  let serverInstance: Awaited<ReturnType<typeof createSharexServer>>;
  let baseUrl = '';
  const prevCors = process.env.CORS_ORIGINS;
  const prevRedis = process.env.REDIS_URL;
  const prevRateLimit = process.env.JOIN_RATE_LIMIT_MAX;

  before(async () => {
    process.env.CORS_ORIGINS = 'https://*.vercel.app,https://sharex-prod.example.com';
    delete process.env.REDIS_URL;
    process.env.JOIN_RATE_LIMIT_MAX = '8';

    serverInstance = await createSharexServer({ standalone: true });
    await new Promise<void>((resolve) => {
      serverInstance.httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = serverInstance.httpServer.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await serverInstance.shutdown();
    if (prevCors === undefined) delete process.env.CORS_ORIGINS;
    else process.env.CORS_ORIGINS = prevCors;
    if (prevRedis === undefined) delete process.env.REDIS_URL;
    else process.env.REDIS_URL = prevRedis;
    if (prevRateLimit === undefined) delete process.env.JOIN_RATE_LIMIT_MAX;
    else process.env.JOIN_RATE_LIMIT_MAX = prevRateLimit;
  });

  test('GET / standalone status, /api/health, and /api/ice-config return valid production payloads and security headers', async () => {
    const rootRes = await fetch(`${baseUrl}/`);
    assert.equal(rootRes.status, 200);
    assert.equal(rootRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(rootRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.equal(rootRes.headers.get('cross-origin-opener-policy'), 'same-origin-allow-popups');
    const rootJson = (await rootRes.json()) as {
      ok: boolean;
      service: string;
      redisConnected: boolean;
      endpoints: string[];
    };
    assert.equal(rootJson.ok, true);
    assert.equal(rootJson.service, 'sharex-signaling');
    assert.equal(rootJson.redisConnected, false);
    assert.ok(rootJson.endpoints.includes('/api/health'));
    assert.ok(rootJson.endpoints.includes('/api/ice-config'));

    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as {
      ok: boolean;
      activeRooms: number;
      redisConnected: boolean;
    };
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.activeRooms, 0);
    assert.equal(healthJson.redisConnected, false);

    const iceRes = await fetch(`${baseUrl}/api/ice-config`);
    assert.equal(iceRes.status, 200);
    assert.equal(iceRes.headers.get('cache-control'), 'no-store');
    const iceJson = (await iceRes.json()) as { iceServers: unknown[]; hasTurnConfigured: boolean };
    assert.ok(Array.isArray(iceJson.iceServers));
    assert.ok(iceJson.iceServers.length >= 1);
  });

  test('CORS middleware allows Vercel preview origins and rejects untrusted origins', async () => {
    const allowedOrigin = 'https://sharex-mwwlcrkt0-demo.vercel.app';
    const preflight = await fetch(`${baseUrl}/api/ice-config`, {
      method: 'OPTIONS',
      headers: {
        Origin: allowedOrigin,
        'Access-Control-Request-Headers': 'cache-control, authorization',
      },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), allowedOrigin);
    const allowHeaders = (preflight.headers.get('access-control-allow-headers') || '').toLowerCase();
    assert.ok(allowHeaders.includes('authorization'));
    assert.ok(allowHeaders.includes('cache-control'));

    const blocked = await fetch(`${baseUrl}/api/ice-config`, {
      headers: { Origin: 'https://malicious-site.evil' },
    });
    assert.equal(blocked.status, 200);
    assert.equal(blocked.headers.get('access-control-allow-origin'), null);
  });

  test('Redis layer cleanly disables itself when REDIS_URL is absent', async () => {
    const layer = await initRedisBackend(serverInstance.io);
    assert.equal(layer.enabled, false);
    assert.equal(layer.isConnected(), false);
    assert.equal(await layer.getCachedRoomStatus('ABCDEF'), null);
    assert.equal(await layer.checkDistributedRateLimit('k', 60_000, 10), null);
    await layer.close();
  });

  test('Full Socket.IO lifecycle: create room, approval gate, reject, approve & trust, auto-reconnect, signaling relay, kick, and end room', async () => {
    const hostSocket = await connectSocket(baseUrl);
    const guestSocket = await connectSocket(baseUrl);
    const intruderSocket = await connectSocket(baseUrl);

    try {
      // 1. Host creates room with approval enabled
      const createRes = await emitAck<{
        ok: boolean;
        room?: { code: string; joinToken: string; peers: Array<{ id: string }> };
        selfPeerId?: string;
      }>(hostSocket, 'room:create', {
        deviceId: 'dev_host_prod_001',
        deviceName: 'Workstation PC',
        deviceType: 'desktop',
        publicKeyJwk: SAMPLE_HOST_KEY,
        publicKeyFingerprint: 'a1b2c3d4e5f6071899aabbccddeeff00',
        requireApproval: true,
        discoverableOnNetwork: true,
        trustedDeviceIds: [],
      });
      assert.equal(createRes.ok, true);
      assert.ok(createRes.room?.code);
      const roomCode = createRes.room!.code;

      // Verify /api/rooms/:code/status reflects live room
      const statusRes = await fetch(`${baseUrl}/api/rooms/${roomCode}/status`);
      const statusJson = (await statusRes.json()) as {
        ok: boolean;
        exists: boolean;
        peerCount: number;
        requireApproval: boolean;
      };
      assert.equal(statusJson.ok, true);
      assert.equal(statusJson.exists, true);
      assert.equal(statusJson.peerCount, 1);
      assert.equal(statusJson.requireApproval, true);

      // 2. First-time Guest joins -> must wait in pending approval queue
      const approvalReqPromise = waitForEvent<{
        pendingPeer: { id: string; deviceName: string };
      }>(hostSocket, 'room:approval-requested');

      const joinPending = await emitAck<{ ok: boolean; status?: string }>(
        guestSocket,
        'room:join',
        {
          roomCode,
          deviceId: 'dev_phone_prod_002',
          deviceName: 'Pixel Phone',
          deviceType: 'mobile',
          publicKeyJwk: SAMPLE_PEER_KEY,
          publicKeyFingerprint: '11223344556677889900aabbccddeeff',
        }
      );
      assert.equal(joinPending.ok, true);
      assert.equal(joinPending.status, 'pending');

      const approvalEvent = await approvalReqPromise;
      assert.equal(approvalEvent.pendingPeer.deviceName, 'Pixel Phone');

      // 3. Unauthorized intruder cannot relay ciphertext into the room
      const badRelay = await emitAck<{ ok: boolean }>(intruderSocket, 'relay:ciphertext', {
        targetPeerId: hostSocket.id,
        kind: 'control',
        data: 'unauthorized-payload',
      });
      assert.equal(badRelay.ok, false);

      // 4. Host approves Guest with rememberDevice = true
      const guestApprovedPromise = waitForEvent<{ room: { peers: unknown[] } }>(
        guestSocket,
        'room:approved'
      );
      const approveRes = await emitAck<{ ok: boolean }>(hostSocket, 'room:approve', {
        peerId: approvalEvent.pendingPeer.id,
        rememberDevice: true,
      });
      assert.equal(approveRes.ok, true);

      const approvedPayload = await guestApprovedPromise;
      assert.equal(approvedPayload.room.peers.length, 2);

      // 5. Authorized Host & Guest exchange WebRTC offer + encrypted relay ciphertext
      const offerReceivedPromise = waitForEvent<{ fromPeerId: string; sdp: { type: string } }>(
        guestSocket,
        'signal:offer'
      );
      hostSocket.emit('signal:offer', {
        targetPeerId: guestSocket.id,
        sdp: { type: 'offer', sdp: 'v=0\r\ns=sharex-test' },
      });
      const receivedOffer = await offerReceivedPromise;
      assert.equal(receivedOffer.fromPeerId, hostSocket.id);
      assert.equal(receivedOffer.sdp.type, 'offer');

      const relayReceivedPromise = waitForEvent<{ fromPeerId: string; data: string }>(
        hostSocket,
        'relay:ciphertext'
      );
      const relayAck = await emitAck<{ ok: boolean }>(guestSocket, 'relay:ciphertext', {
        targetPeerId: hostSocket.id,
        kind: 'control',
        data: 'opaque-encrypted-frame-abc123',
      });
      assert.equal(relayAck.ok, true);
      const relayPayload = await relayReceivedPromise;
      assert.equal(relayPayload.fromPeerId, guestSocket.id);
      assert.equal(relayPayload.data, 'opaque-encrypted-frame-abc123');

      // 6. Trusted Guest leaves & reconnects -> auto-connects WITHOUT approval prompt!
      await emitAck(guestSocket, 'room:leave', {});
      const autoJoinRes = await emitAck<{
        ok: boolean;
        status?: string;
        autoApproved?: boolean;
      }>(guestSocket, 'room:join', {
        roomCode,
        deviceId: 'dev_phone_prod_002',
        deviceName: 'Pixel Phone',
        deviceType: 'mobile',
        publicKeyJwk: SAMPLE_PEER_KEY,
        publicKeyFingerprint: '11223344556677889900aabbccddeeff',
      });
      assert.equal(autoJoinRes.ok, true);
      assert.equal(autoJoinRes.status, 'joined');
      assert.equal(autoJoinRes.autoApproved, true);

      // 7. Host kicks Guest -> Guest receives room:kicked
      const kickedPromise = waitForEvent<{ message: string }>(guestSocket, 'room:kicked');
      const kickRes = await emitAck<{ ok: boolean }>(hostSocket, 'room:kick', {
        peerId: guestSocket.id,
      });
      assert.equal(kickRes.ok, true);
      const kickEvt = await kickedPromise;
      assert.ok(kickEvt.message.length > 0);

      // 8. Host ends room -> activeRooms drops back to 0
      const endRes = await emitAck<{ ok: boolean }>(hostSocket, 'room:end', {});
      assert.equal(endRes.ok, true);

      const healthAfter = (await (await fetch(`${baseUrl}/api/health`)).json()) as {
        activeRooms: number;
      };
      assert.equal(healthAfter.activeRooms, 0);
    } finally {
      hostSocket.disconnect();
      guestSocket.disconnect();
      intruderSocket.disconnect();
    }
  });

  test('REST status endpoint enforces IP rate limiting (HTTP 429) on brute-force probes', async () => {
    const probeIp = '203.0.113.77';
    let got429 = false;
    for (let i = 0; i < 24; i += 1) {
      const res = await fetch(`${baseUrl}/api/rooms/ZZZZZZ/status`, {
        headers: { 'x-forwarded-for': probeIp },
      });
      if (res.status === 429) {
        got429 = true;
        break;
      }
    }
    assert.equal(got429, true, 'Expected HTTP 429 after exceeding rate limit window');
  });

  test('Express error middleware returns clean JSON 400 on malformed JSON payloads', async () => {
    const res = await fetch(`${baseUrl}/api/health`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"broken": ',
    });
    assert.equal(res.status, 400);
    const body = (await res.json()) as { ok: boolean; code: string };
    assert.equal(body.ok, false);
    assert.equal(body.code, 'INVALID_JSON');
  });

  test('Switching rooms via room:create cleanly notifies remaining peers in previous room', async () => {
    const peerA = await connectSocket(baseUrl);
    const peerB = await connectSocket(baseUrl);
    try {
      const room1 = await emitAck<{ ok: boolean; room?: { code: string } }>(peerA, 'room:create', {
        deviceId: 'dev_switch_a',
        deviceName: 'Laptop A',
        deviceType: 'desktop',
        publicKeyJwk: SAMPLE_HOST_KEY,
        publicKeyFingerprint: 'a1b2c3d4e5f6071899aabbccddeeff00',
        requireApproval: false,
        discoverableOnNetwork: false,
        trustedDeviceIds: [],
      });
      assert.equal(room1.ok, true);

      const joinB = await emitAck<{ ok: boolean; status?: string }>(peerB, 'room:join', {
        roomCode: room1.room!.code,
        deviceId: 'dev_switch_b',
        deviceName: 'Phone B',
        deviceType: 'mobile',
        publicKeyJwk: SAMPLE_PEER_KEY,
        publicKeyFingerprint: '11223344556677889900aabbccddeeff',
      });
      assert.equal(joinB.ok, true);
      assert.equal(joinB.status, 'joined');

      // Peer A switches to a brand-new room -> Peer B must receive room:peer-left
      const peerLeftPromise = waitForEvent<{ peerId: string }>(peerB, 'room:peer-left');
      const room2 = await emitAck<{ ok: boolean; room?: { code: string } }>(peerA, 'room:create', {
        deviceId: 'dev_switch_a',
        deviceName: 'Laptop A',
        deviceType: 'desktop',
        publicKeyJwk: SAMPLE_HOST_KEY,
        publicKeyFingerprint: 'a1b2c3d4e5f6071899aabbccddeeff00',
        requireApproval: false,
        discoverableOnNetwork: false,
        trustedDeviceIds: [],
      });
      assert.equal(room2.ok, true);
      assert.notEqual(room2.room!.code, room1.room!.code);

      const leftEvt = await peerLeftPromise;
      assert.equal(leftEvt.peerId, peerA.id);
    } finally {
      peerA.disconnect();
      peerB.disconnect();
    }
  });
});
