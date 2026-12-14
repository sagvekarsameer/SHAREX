import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { Server as SocketIOServer } from 'socket.io';
import { getServerConfig } from './config/env';
import { RoomManager, hashNetworkAddress } from './services/roomManager';
import { attachSignalingHandlers } from './sockets/signalingHandler';

export async function createSharexServer() {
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
    const normalized = origin.replace(/\/+$/, '');
    const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    return (
      normalized.startsWith('http://localhost:') ||
      normalized.startsWith('http://127.0.0.1:') ||
      (Boolean(appUrl) && normalized === appUrl) ||
      extraCorsOrigins.includes(normalized) ||
      /^https:\/\/[a-z0-9-]+\.run\.app$/i.test(normalized)
    );
  };

  // Minimal safe headers + explicit allowlist CORS for split frontend/backend deployments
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

  attachSignalingHandlers(io, roomManager);

  // REST API routes
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'sharex-signaling',
      activeRooms: roomManager.getActiveRoomCount(),
      hasTurnConfigured: config.hasTurnConfigured,
    });
  });

  app.get('/api/ice-config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      iceServers: config.getIceServers(),
      hasTurnConfigured: config.hasTurnConfigured,
    });
  });

  app.get('/api/rooms/:code/status', (req, res) => {
    const rawIp =
      (typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0].trim()
        : req.ip) || '127.0.0.1';
    const rate = roomManager.checkRateLimit(`status:${hashNetworkAddress(rawIp)}`);
    if (!rate.allowed) {
      res.status(429).json({ ok: false, message: 'Too many requests. Please try again shortly.' });
      return;
    }

    const code = String(req.params.code || '');
    const status = roomManager.getRoomStatus(code);
    res.json({ ok: true, ...status });
  });

  // Frontend mounting: Vite middleware in development, static dist in production
  const rootDir = process.cwd();
  const distDir = path.resolve(rootDir, 'dist');

  if (!config.isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir, { index: false }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/socket.io')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return { app, httpServer, io, config };
}
