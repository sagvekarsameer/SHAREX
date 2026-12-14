import { createSharexServer } from './server/src/app';

async function bootstrap() {
  const { httpServer, config } = await createSharexServer();

  httpServer.listen(config.port, '0.0.0.0', () => {
    console.log(`[SHAREX] Server running on http://0.0.0.0:${config.port}`);
  });
}

bootstrap().catch((err) => {
  console.error('[SHAREX] Fatal startup error:', err);
  process.exit(1);
});
