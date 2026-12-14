import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createSharexServer } from './server/src/app';

async function bootstrap() {
  const { app, httpServer, config } = await createSharexServer();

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

  httpServer.listen(config.port, '0.0.0.0', () => {
    console.log(`[SHAREX] Server running on http://0.0.0.0:${config.port}`);
  });
}

bootstrap().catch((err) => {
  console.error('[SHAREX] Fatal startup error:', err);
  process.exit(1);
});
