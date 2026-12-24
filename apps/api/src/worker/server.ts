import { env } from 'cloudflare:workers';
import { configureDb, runtimeRole } from '@erxes/core-db';
import { createApp } from '~/app';
import { config } from '~/config';
import { setBindings } from '~/lib/platform';
import { loadSigningKeys } from '~/lib/signing';
import { logger } from '~/logger';
import { runsAgents } from '~/modules/agents/host';
import { recoverAgents, resumeAgent } from '~/modules/agents/recovery';
import { discordGateway } from '~/modules/integrations/discordGateway';
import { JOBS } from '~/modules/jobs/registry';
import { joinJobs, runJobHere, startJobs } from '~/modules/jobs/runner';
import { fetchLicense } from '~/modules/license/activation';
import { liveHub } from '~/modules/live/hub';
import { syncPluginSecrets } from '~/modules/plugins/plugins.service';
import { followRelay, startRelay } from './liveRelay';
import { coreOfOrg } from './route';
import { TunnelSocket } from './tunnelSocket';

/** Where core's app listens inside the Worker: only `handleAsNodeRequest` reaches it. */
const PORT = 3400;

/** Each core has its own connections, and one organisation needs few. */
const POOL_MAX = 4;

const log = logger.child({ component: 'main' });

setBindings({
  files: env.FILES,
  runner: () => env.RUNNER.get(env.RUNNER.newUniqueId()),
  resumeAgent: (conversation) =>
    env.CORE.getByName(coreOfOrg(conversation.orgId)).resumeAgent(conversation),
});

// Once for every core this process holds: what the app keeps for one, it keeps per host.
createApp().listen(PORT);

const postgres = () => {
  const { host } = new URL(config.data.url);

  return new TunnelSocket(() => env.POSTGRES.connect(host));
};

const connect = () => {
  loadSigningKeys();
  configureDb({
    ...config.data,
    // The tunnel encrypts the way to Postgres.
    ssl: false,
    stream: postgres,
    poolMax: POOL_MAX,
    applicationName: 'erxes-core',
    onIdleError: (error) => log.warn({ err: error }, 'idle database connection failed'),
  });
};

/** Starts a core that serves requests and runs the jobs the background core sends it. */
const startServing = async () => {
  connect();
  await joinJobs(JOBS);
};

/**
 * Starts the one core that works for every organisation, as `src/main.ts` does in Node. It fetches
 * jobs, which each organisation's core runs, keeps the schedules, listens for live updates and
 * holds the Discord connections.
 */
const startBackground = async () => {
  connect();

  const role = await runtimeRole();

  if (role.bypassesRls) {
    throw new Error(
      `the database role "${role.name}" bypasses row level security: tenant isolation is off`,
    );
  }

  await syncPluginSecrets();
  await startJobs(JOBS, {
    work: true,
    send: (orgId, name, job) => env.CORE.getByName(coreOfOrg(orgId)).runJob(name, job),
  });

  fetchLicense().catch((error: unknown) => {
    log.error({ err: error }, 'could not store the erxes license');
  });

  const relay = startRelay();

  liveHub().start({ stream: postgres });
  discordGateway().start();

  recoverAgents().catch((error: unknown) => {
    log.error({ err: error }, 'could not resume unfinished agent runs');
  });

  log.info('background core ready');

  return relay;
};

/** Whether it has work no request waits for: a browser's stream to feed, or an agent running. */
const isBusy = () => liveHub().listenerCount('state') > 0 || runsAgents();

/** What `Core` calls, loaded with core's modules by its first call. */
export const server = {
  PORT,
  startServing,
  startBackground,
  isBusy,
  followRelay,
  liveHub,
  runJobHere,
  resumeAgent,
};

export type Server = typeof server;
