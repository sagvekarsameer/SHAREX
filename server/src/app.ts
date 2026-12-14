import http from 'node:http';
import express from 'express';
import { Server as SocketIOServer } from 'socket.io';
import { getServerConfig } from './config/env';
import { RoomManager, hashNetworkAddress } from './services/roomManager';
import { attachSignalingHandlers } from './sockets/signalingHandler';
import { initRedisBackend } from './services/redisStore';

export interface CreateSharexServerOptions {
  /** When true (standalone backend deploy on Render), serves a JSON status payload on GET /. */
  standalone?: boolean;
}

/**
 * Matches an origin against exact entries or safe wildcard subdomain patterns
 * such as "https://*.vercel.app".
 */
export function matchesAllowedOrigin(origin: string, pattern: string): boolean {
  const cleanOrigin = origin.trim().replace(/\/+$/, '');
  const cleanPattern = pattern.trim().replace(/\/+$/, '');
  if (!cleanPattern) return false;
  if (cleanOrigin === cleanPattern) return true;

  if (cleanPattern.includes('*.')) {
    const escaped = cleanPattern
      .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\*\\\./g, '[a-z0-9-]+\\.');
    return new RegExp(`^${escaped}$`, 'i').test(cleanOrigin);
  }

  return false;
}

export async function createSharexServer(options: CreateSharexServerOptions = {}) {
  const config = getServerConfig();
  const app = express();
  const httpServer = http.createServer(app);

  app.set('trust proxy', true);
  app.use(express.json({ limit: '64kb' }));

  const extraCorsOrigins = (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  const isAllowedOrigin = (origin?: string): boolean => {
    if (!origin) return true;
    const normalized = origin.trim().replace(/\/+$/, '');
    const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    return (
      normalized.startsWith('http://localhost:') ||
      normalized.startsWith('http://127.0.0.1:') ||
      (Boolean(appUrl) && matchesAllowedOrigin(normalized, appUrl)) ||
      extraCorsOrigins.some((pattern) => matchesAllowedOrigin(normalized, pattern)) ||
      /^https:\/\/[a-z0-9-]+\.run\.app$/i.test(normalized)
    );
  };

  // Security headers + explicit allowlist CORS for split frontend/backend deployments
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    const origin = req.headers.origin;
    if (origin && isAllowedOrigin(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  const roomManager = new RoomManager({
    sessionTtlMs: config.sessionTtlMs,
    maxPeersPerRoom: config.maxPeersPerRoom,
    joinRateLimitWindowMs: config.joinRateLimitWindowMs,
    joinRateLimitMaxAttempts: config.joinRateLimitMaxAttempts,
  });

  const io = new SocketIOServer(httpServer, {
    path: '/socket.io',
    maxHttpBufferSize: 512 * 1024, // 512 KB max signaling / encrypted chunk frame
    pingInterval: 15_000,
    pingTimeout: 20_000,
    cors: {
      origin: (origin, callback) => {
        if (isAllowedOrigin(origin)) {
          return callback(null, true);
        }
        return callback(new Error('Origin not allowed by CORS'));
      },
      methods: ['GET', 'POST'],
    },
  });

  const redisBackend = await initRedisBackend(io);
  const stopSignaling = attachSignalingHandlers(io, roomManager, redisBackend);

  // REST API routes
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'sharex-signaling',
      activeRooms: roomManager.getActiveRoomCount(),
      hasTurnConfigured: config.hasTurnConfigured,
      redisConnected: redisBackend.isConnected(),
    });
  });

  app.get('/api/ice-config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      iceServers: config.getIceServers(),
      hasTurnConfigured: config.hasTurnConfigured,
    });
  });

  app.get('/api/rooms/:code/status', async (req, res) => {
    const rawIp =
      (typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0].trim()
        : req.ip) || '127.0.0.1';
    const rateKey = `status:${hashNetworkAddress(rawIp)}`;
    const distributedRate = await redisBackend.checkDistributedRateLimit(
      rateKey,
      config.joinRateLimitWindowMs,
      config.joinRateLimitMaxAttempts
    );
    const rate = distributedRate ?? roomManager.checkRateLimit(rateKey);
    if (!rate.allowed) {
      res.status(429).json({ ok: false, message: 'Too many requests. Please try again shortly.' });
      return;
    }

    const code = String(req.params.code || '');
    const localStatus = roomManager.getRoomStatus(code);
    if (localStatus.exists) {
      res.json({ ok: true, ...localStatus });
      return;
    }
    const cached = await redisBackend.getCachedRoomStatus(code);
    res.json({ ok: true, ...(cached ?? localStatus) });
  });

  if (options.standalone) {
    app.get('/', (_req, res) => {
      res.json({
        ok: true,
        service: 'sharex-signaling',
        redisConnected: redisBackend.isConnected(),
        endpoints: ['/api/health', '/api/ice-config', '/socket.io'],
      });
    });
  }

  const shutdown = async (): Promise<void> => {
    stopSignaling();
    await redisBackend.close();
    await new Promise<void>((resolve) => {
      io.close(() => resolve());
    });
    if (httpServer.listening) {
      await new Promise<void>((resolve) => {
        httpServer.close(() => resolve());
      });
    }
  };

  return { app, httpServer, io, config, redisBackend, roomManager, shutdown };
}
