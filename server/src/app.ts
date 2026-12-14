import http from 'node:http';
import express, { type NextFunction, type Request, type Response } from 'express';
import { Server as SocketIOServer } from 'socket.io';
import { z } from 'zod';
import { getServerConfig } from './config/env';
import { RoomManager, hashNetworkAddress } from './services/roomManager';
import { VaultAuthService } from './services/vaultAuth';
import { attachSignalingHandlers } from './sockets/signalingHandler';
import { initRedisBackend } from './services/redisStore';
import { createServerLogger } from './utils/logger';

const apiLog = createServerLogger('api');
const corsLog = createServerLogger('cors');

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
      normalized === 'https://www.sharex.in' ||
      normalized === 'https://sharex.in' ||
      (Boolean(appUrl) && matchesAllowedOrigin(normalized, appUrl)) ||
      extraCorsOrigins.some((pattern) => matchesAllowedOrigin(normalized, pattern)) ||
      /^https:\/\/[a-z0-9-]+\.run\.app$/i.test(normalized)
    );
  };

  // Security headers, request latency/error logging, and explicit allowlist CORS
  app.use((req, res, next) => {
    const startedAt = Date.now();
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');

    const origin = req.headers.origin;
    if (origin) {
      if (isAllowedOrigin(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Content-Type, Authorization, Cache-Control, Pragma'
        );
      } else {
        corsLog.warn('Blocked HTTP request from disallowed origin', {
          origin,
          method: req.method,
          path: req.path,
        });
      }
    }

    if (req.path.startsWith('/api/')) {
      res.on('finish', () => {
        const durationMs = Date.now() - startedAt;
        if (res.statusCode >= 500) {
          apiLog.error('API request failed', {
            method: req.method,
            path: req.path,
            status: res.statusCode,
            durationMs,
          });
        } else if (res.statusCode >= 400) {
          apiLog.warn('API request rejected', {
            method: req.method,
            path: req.path,
            status: res.statusCode,
            durationMs,
          });
        }
      });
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

  const vaultAuth = new VaultAuthService();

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
        corsLog.warn('Blocked Socket.IO handshake from disallowed origin', { origin });
        return callback(new Error('Origin not allowed by CORS'));
      },
      methods: ['GET', 'POST'],
    },
  });

  io.engine.on('connection_error', (err: { code?: number; message?: string }) => {
    apiLog.warn('Socket.IO engine connection error', {
      code: err.code,
      message: err.message,
    });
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

  app.get('/api/rooms/:code/status', async (req, res, next) => {
    try {
      const rawIp =
        (typeof req.headers['x-forwarded-for'] === 'string'
          ? req.headers['x-forwarded-for'].split(',')[0].trim()
          : req.ip) || '127.0.0.1';
      const netHash = hashNetworkAddress(rawIp);
      const rateKey = `status:${netHash}`;
      const distributedRate = await redisBackend.checkDistributedRateLimit(
        rateKey,
        config.joinRateLimitWindowMs,
        config.joinRateLimitMaxAttempts
      );
      const rate = distributedRate ?? roomManager.checkRateLimit(rateKey);
      if (!rate.allowed) {
        apiLog.warn('Room status endpoint rate limit exceeded', {
          netHash,
          retryAfterMs: rate.retryAfterMs,
        });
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
    } catch (err) {
      next(err);
    }
  });

  // Secret Chamber & Admin CMS Server-Verified Passcode Gate (/api/vault/*)
  const extractBearer = (req: Request): string | null => {
    const authHeader = req.headers.authorization;
    if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) return null;
    return authHeader.slice(7).trim() || null;
  };

  const getClientNetHash = (req: Request): string => {
    const rawIp =
      (typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0].trim()
        : req.ip) || '127.0.0.1';
    return hashNetworkAddress(rawIp);
  };

  const VaultPasscodeSchema = z.object({
    passcode: z.string().min(1).max(128),
  });

  const VaultRotateSchema = z.object({
    currentPasscode: z.string().min(1).max(128),
    newPasscode: z.string().min(6).max(128),
  });

  app.get('/api/vault/status', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const netHash = getClientNetHash(req);
    const status = vaultAuth.getStatus(netHash);
    const token = extractBearer(req);
    const verified = vaultAuth.verifyToken(token);
    res.json({
      ok: true,
      ...status,
      authenticated: verified.valid,
      expiresAt: verified.expiresAt ?? null,
    });
  });

  app.post('/api/vault/setup', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const parsed = VaultPasscodeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: 'Enter a passcode between 6 and 128 characters.' });
      return;
    }
    const result = vaultAuth.claimPasscode(parsed.data.passcode);
    if (!result.ok) {
      res.status(result.code === 'ALREADY_CONFIGURED' ? 409 : 400).json(result);
      return;
    }
    res.json(result);
  });

  app.post('/api/vault/unlock', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const parsed = VaultPasscodeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: 'Passcode is required.' });
      return;
    }
    const netHash = getClientNetHash(req);
    const result = vaultAuth.unlock(parsed.data.passcode, netHash);
    if (!result.ok) {
      const codeStatus =
        result.code === 'LOCKED_OUT' ? 429 : result.code === 'NOT_CONFIGURED' ? 400 : 401;
      res.status(codeStatus).json(result);
      return;
    }
    res.json(result);
  });

  app.post('/api/vault/lock', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    vaultAuth.revokeToken(extractBearer(req));
    res.json({ ok: true });
  });

  app.post('/api/vault/rotate', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const token = extractBearer(req);
    if (!vaultAuth.verifyToken(token).valid) {
      res.status(401).json({ ok: false, message: 'Unlock the Secret Chamber before changing the passcode.' });
      return;
    }
    const parsed = VaultRotateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: 'New passcode must be at least 6 characters.' });
      return;
    }
    const result = vaultAuth.rotatePasscode(parsed.data.currentPasscode, parsed.data.newPasscode);
    if (!result.ok) {
      res.status(400).json(result);
      return;
    }
    vaultAuth.revokeToken(token);
    res.json(result);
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

  // Express error handling middleware (clean JSON on malformed bodies or unexpected errors)
  app.use((err: Error & { status?: number; type?: string }, req: Request, res: Response, _next: NextFunction) => {
    const isBodyParseError =
      err.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400);
    if (isBodyParseError) {
      apiLog.warn('Malformed JSON request body', { method: req.method, path: req.path });
      res.status(400).json({ ok: false, code: 'INVALID_JSON', message: 'Invalid JSON request payload.' });
      return;
    }

    const status = typeof err.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
    apiLog.error('Unhandled Express error', {
      method: req.method,
      path: req.path,
      status,
      error: err.message,
    });
    res.status(status).json({
      ok: false,
      code: 'INTERNAL_ERROR',
      message: status >= 500 ? 'Internal server error.' : err.message,
    });
  });

  apiLog.info('Server initialized', {
    standalone: Boolean(options.standalone),
    isProduction: config.isProduction,
    corsAllowlistCount: extraCorsOrigins.length,
    hasTurnConfigured: config.hasTurnConfigured,
    redisConnected: redisBackend.isConnected(),
  });

  const shutdown = async (): Promise<void> => {
    apiLog.info('Shutting down signaling server', {
      activeRooms: roomManager.getActiveRoomCount(),
    });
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
