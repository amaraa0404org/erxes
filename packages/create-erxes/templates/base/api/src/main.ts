import { config } from '#/config.ts';
import { manifest } from '#/manifest.ts';
import { pool } from '#/db/client.ts';
import { logger } from '#/logger.ts';
import { prepare } from '#/prepare.ts';
import { createApp } from '#/server.ts';

const start = async () => {
  await prepare();

  const server = createApp().listen(config.port, () => {
    logger.info(`API on ${config.publicUrl}, UI entry ${manifest.ui.entry}`);
  });

  const stop = () => server.close(() => void pool.end());

  process.once('SIGTERM', stop);

  process.once('SIGINT', stop);
};

// Like core: a failed start logs why and exits, and the container restarts it.
start().catch((error: unknown) => {
  logger.fatal({ err: error }, 'failed to start');
  process.exit(1);
});
