import { createSharexServer } from './app';

async function bootstrap() {
  const { httpServer, config } = await createSharexServer({ standalone: true });

  httpServer.listen(config.port, '0.0.0.0', () => {
    console.log(`[SHAREX Backend] Signaling server listening on http://0.0.0.0:${config.port}`);
  });
}

bootstrap().catch((err) => {
  console.error('[SHAREX Backend] Fatal startup error:', err);
  process.exit(1);
});
