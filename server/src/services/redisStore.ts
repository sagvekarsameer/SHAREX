import Redis from 'ioredis';
import { createAdapter } from '@socket.io/redis-adapter';
import type { Server as SocketIOServer } from 'socket.io';
import type { RoomSnapshot } from '../types/signaling';
import { createServerLogger } from '../utils/logger';

const redisLog = createServerLogger('redis');

export interface CachedRoomStatus {
  exists: boolean;
  expired: boolean;
  peerCount: number;
  requireApproval: boolean;
  expiresAt: number;
}

export interface RedisBackendLayer {
  readonly enabled: boolean;
  isConnected: () => boolean;
  cacheRoomSnapshot: (room: RoomSnapshot) => Promise<void>;
  deleteRoomCache: (code: string) => Promise<void>;
  getCachedRoomStatus: (code: string) => Promise<CachedRoomStatus | null>;
  checkDistributedRateLimit: (
    key: string,
    windowMs: number,
    maxAttempts: number
  ) => Promise<{ allowed: boolean; retryAfterMs: number } | null>;
  close: () => Promise<void>;
}

const ROOM_KEY_PREFIX = 'sharex:room:';
const RATE_KEY_PREFIX = 'sharex:rate:';

function sanitizeRedisKeySegment(input: string): string {
  return input.replace(/[^a-zA-Z0-9:_-]/g, '').slice(0, 80);
}

function getSafeRedisErrorCode(err: unknown): string {
  if (err && typeof err === 'object') {
    const code = (err as { code?: unknown }).code;
    if (typeof code === 'string' && code.length > 0) return code;
    const name = (err as { name?: unknown }).name;
    if (typeof name === 'string' && name.length > 0) return name;
  }
  return 'REDIS_ERROR';
}

/**
 * Creates an optional Redis layer (ioredis + @socket.io/redis-adapter).
 * Activates automatically whenever server-side REDIS_URL is configured;
 * cleanly falls back to in-memory operation when REDIS_URL is empty.
 */
export async function initRedisBackend(io: SocketIOServer): Promise<RedisBackendLayer> {
  const redisUrl = (process.env.REDIS_URL || '').trim();

  if (!redisUrl) {
    redisLog.info('REDIS_URL not configured; using fast in-memory room store');
    return {
      enabled: false,
      isConnected: () => false,
      cacheRoomSnapshot: async () => {},
      deleteRoomCache: async () => {},
      getCachedRoomStatus: async () => null,
      checkDistributedRateLimit: async () => null,
      close: async () => {},
    };
  }

  let connected = false;
  const isTls = redisUrl.startsWith('rediss://');
  const baseOptions = {
    maxRetriesPerRequest: 2,
    enableReadyCheck: true,
    lazyConnect: true,
    ...(isTls ? { tls: {} } : {}),
  };

  const pubClient = new Redis(redisUrl, baseOptions);
  const subClient = pubClient.duplicate();

  // Never log REDIS_URL or credentials in error handlers — log safe error codes only
  pubClient.on('ready', () => {
    connected = true;
    redisLog.info('Redis pub client ready', { tls: isTls });
  });
  pubClient.on('close', () => {
    if (connected) {
      redisLog.warn('Redis pub connection closed; falling back to in-memory until reconnected');
    }
    connected = false;
  });
  pubClient.on('error', (err) => {
    connected = false;
    redisLog.warn('Redis pub client error', { code: getSafeRedisErrorCode(err) });
  });
  subClient.on('error', (err) => {
    redisLog.warn('Redis sub client error', { code: getSafeRedisErrorCode(err) });
  });

  try {
    await Promise.all([pubClient.connect(), subClient.connect()]);
    io.adapter(createAdapter(pubClient, subClient));
    connected = true;
    redisLog.info('Redis connected (Socket.IO adapter + room cache active)', { tls: isTls });
  } catch (err) {
    connected = false;
    redisLog.warn('Redis unavailable at startup; using fast in-memory fallback', {
      code: getSafeRedisErrorCode(err),
    });
    try {
      pubClient.disconnect();
      subClient.disconnect();
    } catch {
      // Ignore cleanup errors
    }
    return {
      enabled: false,
      isConnected: () => false,
      cacheRoomSnapshot: async () => {},
      deleteRoomCache: async () => {},
      getCachedRoomStatus: async () => null,
      checkDistributedRateLimit: async () => null,
      close: async () => {},
    };
  }

  return {
    enabled: true,
    isConnected: () => connected && pubClient.status === 'ready',

    async cacheRoomSnapshot(room: RoomSnapshot): Promise<void> {
      if (!connected) return;
      const ttlMs = Math.max(1000, room.expiresAt - Date.now());
      const key = `${ROOM_KEY_PREFIX}${sanitizeRedisKeySegment(room.code)}`;
      const payload: CachedRoomStatus = {
        exists: true,
        expired: false,
        peerCount: room.peers.length,
        requireApproval: room.requireApproval,
        expiresAt: room.expiresAt,
      };
      try {
        await pubClient.set(key, JSON.stringify(payload), 'PX', ttlMs);
      } catch (err) {
        redisLog.warn('Failed to write room cache entry', { code: getSafeRedisErrorCode(err) });
      }
    },

    async deleteRoomCache(code: string): Promise<void> {
      if (!connected) return;
      const key = `${ROOM_KEY_PREFIX}${sanitizeRedisKeySegment(code)}`;
      try {
        await pubClient.del(key);
      } catch (err) {
        redisLog.warn('Failed to delete room cache entry', { code: getSafeRedisErrorCode(err) });
      }
    },

    async getCachedRoomStatus(code: string): Promise<CachedRoomStatus | null> {
      if (!connected) return null;
      const key = `${ROOM_KEY_PREFIX}${sanitizeRedisKeySegment(code)}`;
      try {
        const raw = await pubClient.get(key);
        if (!raw) return null;
        return JSON.parse(raw) as CachedRoomStatus;
      } catch (err) {
        redisLog.warn('Failed to read room cache entry', { code: getSafeRedisErrorCode(err) });
        return null;
      }
    },

    async checkDistributedRateLimit(
      rawKey: string,
      windowMs: number,
      maxAttempts: number
    ): Promise<{ allowed: boolean; retryAfterMs: number } | null> {
      if (!connected) return null;
      const key = `${RATE_KEY_PREFIX}${sanitizeRedisKeySegment(rawKey)}`;
      try {
        const count = await pubClient.incr(key);
        if (count === 1) {
          await pubClient.pexpire(key, windowMs);
        }
        if (count > maxAttempts) {
          const pttl = await pubClient.pttl(key);
          return { allowed: false, retryAfterMs: Math.max(1000, pttl) };
        }
        return { allowed: true, retryAfterMs: 0 };
      } catch (err) {
        redisLog.warn('Distributed rate-limit check failed; falling back to local limiter', {
          code: getSafeRedisErrorCode(err),
        });
        return null;
      }
    },

    async close(): Promise<void> {
      connected = false;
      await Promise.allSettled([pubClient.quit(), subClient.quit()]);
      redisLog.info('Redis clients closed');
    },
  };
}
