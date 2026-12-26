// Already loaded by `node --import` (see the file), which is what lets it patch http, express and pg.
import { stopTracing } from '~/instrumentation';
import { blockedIndexFunctions, closeDb, configureDb, runtimeRole } from '@erxes/core-db';
import { createApp } from '~/app';
import { config } from '~/config';
import { useExtensions } from '~/extensions/extensions';
import { extensionJobs } from '~/extensions/jobs';
import { loadExtensions } from '~/extensions/loadExtensions';
import { migrateAsOwner } from '~/lib/migrateDb';
import { stopServing } from '~/lib/shutdown';
import { loadSigningKeys } from '~/lib/signing';
import { recoverAgents } from '~/modules/agents/recovery';
import { startJobs } from '~/modules/jobs/runner';
import { JOBS } from '~/modules/jobs/registry';
import { fetchLicense } from '~/modules/license/activation';
import { liveHub } from '~/modules/live/hub';
import { serveWebSockets } from '~/modules/live/webSockets';
import { discordGateway } from '~/modules/integrations/discordGateway';
import { syncPluginSecrets } from '~/modules/plugins/plugins.service';
import { logger } from '~/logger';

const log = logger.child({ component: 'main' });

const start = async () => {
  loadSigningKeys();
  useExtensions(await loadExtensions(config.extensions));

  // Production migrates with its own command and role (`pnpm db:migrate`);
  // development migrates on start for convenience, the same way.
  if (config.data.migrateOnStart) {
    const { applied } = await migrateAsOwner('erxes-core-migrate');

    if (applied.length) {
      log.info({ migrations: applied }, 'applied migrations');
    }
  }

  configureDb({
    ...config.data,
    applicationName: 'erxes-core',
    onIdleError: (error) => log.warn({ err: error }, 'idle database connection failed'),
  });

  // Tenant isolation relies on row level security: a role that bypasses it
  // (superuser, BYPASSRLS) turns it off, so it is refused.
  const role = await runtimeRole();

  if (role.bypassesRls) {
    throw new Error(
      `the database role "${role.name}" bypasses row level security: tenant isolation is off. Set DATA_ROLE and DATA_RUNTIME_ROLE to a runtime role (.env.example), or DATA_URL to its login (pnpm db:grant <role>).`,
    );
  }

  const blocked = await blockedIndexFunctions();

  if (blocked.length) {
    log.warn(
      { functions: blocked },
      'search, "contains" filters and email lookups read every row: row level security keeps these functions off their indexes until a superuser runs pnpm db:migrate, which marks them LEAKPROOF',
    );
  }

  await syncPluginSecrets();
  await startJobs([...JOBS, ...extensionJobs()], { work: true });

  // A new activation key takes effect now, not at the next daily fetch. It waits on erxes.io, so the
  // API starts without it; a failure keeps the last license and says why in Settings › License.
  fetchLicense().catch((error: unknown) => {
    log.error({ err: error }, 'could not store the erxes license');
  });

  const app = createApp();

  const server = app.listen({ port: config.port, host: config.bindHost }, () => {
    log.info({ port: config.port, tracing: Boolean(config.otel.endpoint) }, 'api ready');
  });

  serveWebSockets(server, app);
  liveHub().start();
  discordGateway().start();

  // createApp registered the agents: what this server ran before a restart goes on now.
  recoverAgents().catch((error: unknown) => {
    log.error({ err: error }, 'could not resume unfinished agent runs');
  });

  server.keepAliveTimeout = 120_000;
  server.headersTimeout = 121_000;

  const shutdown = (signal: string) => {
    log.info({ signal }, 'shutting down');
    stopServing(server)
      .then(() => {
        discordGateway().stop();

        return Promise.all([closeDb(), stopTracing()]);
      })
      .then(() => log.info('stopped'))
      .catch((error: unknown) => {
        log.error({ err: error }, 'shutdown failed');
        process.exitCode = 1;
      })
      .finally(() => process.exit());
  };

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => shutdown(signal));
  }
};

start().catch((error: unknown) => {
  log.fatal({ err: error }, 'failed to start');
  process.exit(1);
});
