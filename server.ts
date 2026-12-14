import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createSharexServer } from './server/src/app';
import { createServerLogger } from './server/src/utils/logger';

const log = createServerLogger('server');

async function bootstrap() {
  const { app, httpServer, config, redisBackend, shutdown } = await createSharexServer();

  // Frontend mounting: Vite middleware in development, static dist in production
  const rootDir = process.cwd();
  const distDir = path.resolve(rootDir, 'dist');

  if (!config.isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    // When HMR & Vite WS are disabled in middleware mode, serve a zero-WebSocket
    // /@vite/client module implementing the exact dev exports (CSS injection & hot stubs)
    // so browsers behind reverse proxies never attempt failing ws://...:24678 connections.
    const NO_WS_VITE_CLIENT = `
const sheetsMap = new Map();

export function updateStyle(id, content) {
  if (typeof document === 'undefined') return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}

export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    if (style.parentNode) style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}

export function createHotContext() {
  const noop = () => {};
  return {
    data: {},
    accept: noop,
    acceptExports: noop,
    dispose: noop,
    prune: noop,
    decline: noop,
    invalidate: noop,
    on: noop,
    off: noop,
    send: noop,
  };
}

export function injectQuery(url, queryToInject) {
  if (!url || (!url.startsWith('.') && !url.startsWith('/'))) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const search = (url.match(/\\?[^#]*/) || [''])[0];
  const hash = (url.match(/#.*$/) || [''])[0];
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + hash;
}

export class ErrorOverlay extends (typeof HTMLElement !== 'undefined' ? HTMLElement : Object) {
  close() {}
}
`;

    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(NO_WS_VITE_CLIENT);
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

  let shuttingDown = false;
  const handleSignal = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info('Received shutdown signal', { signal });
    void shutdown().finally(() => process.exit(0));
  };

  process.on('SIGTERM', () => handleSignal('SIGTERM'));
  process.on('SIGINT', () => handleSignal('SIGINT'));
  process.on('unhandledRejection', (reason) => {
    log.error('Unhandled promise rejection', {
      error: reason instanceof Error ? reason.message : String(reason),
    });
  });

  httpServer.listen(config.port, '0.0.0.0', () => {
    log.info('Full-stack server listening', {
      url: `http://0.0.0.0:${config.port}`,
      mode: config.isProduction ? 'production' : 'development',
      redisConnected: redisBackend.isConnected(),
      turnConfigured: config.hasTurnConfigured,
    });
  });
}

bootstrap().catch((err) => {
  log.error('Fatal startup error', { error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
