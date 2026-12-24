import { config } from '#/config.ts';
import { core } from '#/core.ts';
import { runMigrations } from '#/db/migrate.ts';
import { logger } from '#/logger.ts';
import { manifest } from '#/manifest.ts';

/** Core installs it automatically in development and self-hosted (PLUGINS_AUTO_INSTALL). */
const register = async () => {
  try {
    return await core.registerManifest(manifest);
  } catch (error) {
    throw new Error(
      `core at ${config.coreUrl} did not take the manifest: check CORE_URL and PLUGIN_SECRET, and that core is up`,
      { cause: error },
    );
  }
};

/** What a new version needs before it takes requests: the database's shape and core's manifest. */
export const prepare = async () => {
  const applied = await runMigrations();

  if (applied.length) logger.info({ applied }, 'applied migrations');

  const { warnings } = await register();

  for (const warning of warnings) logger.warn({ warning }, 'manifest');
};
