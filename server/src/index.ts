import { createSharexServer } from './app';
import { createServerLogger } from './utils/logger';

const log = createServerLogger('backend');

async function bootstrap() {
  const { httpServer, config, redisBackend, shutdown } = await createSharexServer({ standalone: true });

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
    log.info('Standalone signaling server listening', {
      url: `http://0.0.0.0:${config.port}`,
      redisConnected: redisBackend.isConnected(),
      turnConfigured: config.hasTurnConfigured,
    });
  });
}

bootstrap().catch((err) => {
  log.error('Fatal startup error', { error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
