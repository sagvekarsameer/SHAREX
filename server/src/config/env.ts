import crypto from 'node:crypto';
import dotenv from 'dotenv';

dotenv.config();

export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface ServerConfig {
  port: number;
  isProduction: boolean;
  sessionTtlMs: number;
  maxPeersPerRoom: number;
  joinRateLimitWindowMs: number;
  joinRateLimitMaxAttempts: number;
  hasTurnConfigured: boolean;
  getIceServers: () => IceServerConfig[];
}

function buildIceServersProvider(): {
  getIceServers: () => IceServerConfig[];
  hasTurnConfigured: boolean;
} {
  const defaultStun: IceServerConfig[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];

  const turnUrlsRaw = (process.env.TURN_URLS || '').trim();
  const turnSharedSecret = (process.env.TURN_SHARED_SECRET || '').trim();

  if (!turnUrlsRaw) {
    return { getIceServers: () => defaultStun, hasTurnConfigured: false };
  }

  const urls = turnUrlsRaw
    .split(',')
    .map((u) => u.trim())
    .filter((u) => /^(stuns?|turns?):/i.test(u));

  if (urls.length === 0) {
    return { getIceServers: () => defaultStun, hasTurnConfigured: false };
  }

  const hasTurn = urls.some((u) => /^turns?:/i.test(u));

  return {
    hasTurnConfigured: hasTurn,
    // Generate short-lived HMAC-SHA1 ephemeral TURN credentials per request so TURN_SHARED_SECRET never leaves the server
    getIceServers: () => {
      if (!turnSharedSecret) {
        return [...defaultStun, { urls }];
      }
      const expiresUnix = Math.floor(Date.now() / 1000) + 600; // 10-minute ephemeral TTL
      const ephemeralUsername = `${expiresUnix}:sharex`;
      const ephemeralCredential = crypto
        .createHmac('sha1', turnSharedSecret)
        .update(ephemeralUsername)
        .digest('base64');

      return [
        ...defaultStun,
        {
          urls,
          username: ephemeralUsername,
          credential: ephemeralCredential,
        },
      ];
    },
  };
}

export function getServerConfig(): ServerConfig {
  const parsedPort = Number.parseInt(process.env.PORT || '3000', 10);
  const parsedTtlMin = Number.parseInt(process.env.SESSION_TTL_MINUTES || '60', 10);
  const { getIceServers, hasTurnConfigured } = buildIceServersProvider();

  return {
    port: Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 3000,
    isProduction: process.env.NODE_ENV === 'production',
    sessionTtlMs: (Number.isFinite(parsedTtlMin) && parsedTtlMin > 0 ? parsedTtlMin : 60) * 60 * 1000,
    maxPeersPerRoom: 8,
    joinRateLimitWindowMs: 60 * 1000,
    joinRateLimitMaxAttempts: 20,
    hasTurnConfigured,
    getIceServers,
  };
}
