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

  // Minimal safe headers (compatible with AI Studio iframe preview)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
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
        // Allow same-origin and local dev origins without wildcard credential leaks
        if (!origin) return callback(null, true);
        const appUrl = process.env.APP_URL;
        if (
          origin.startsWith('http://localhost:') ||
          origin.startsWith('http://127.0.0.1:') ||
          (appUrl && origin === appUrl) ||
          /^https:\/\/[a-z0-9-]+\.run\.app$/i.test(origin)
        ) {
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
