import type { Duplex } from 'node:stream';
import { EmailMessage } from 'cloudflare:email';
import { env } from 'cloudflare:workers';
import { configureDb, runtimeRole } from '@erxes/core-db';
import { createApp } from '~/app';
import { config } from '~/config';
import { extensionJobs } from '~/extensions/jobs';
import { useExtensions } from '~/extensions/extensions';
import { extensionOf } from '~/extensions/loadExtensions';
import { setBindings } from '~/lib/platform';
import { loadSigningKeys } from '~/lib/signing';
import { logger } from '~/logger';
import { agentsWork, closeAgents, runsAgents } from '~/modules/agents/host';
import { recoverAgents, resumeAgent } from '~/modules/agents/recovery';
import { discordGateway } from '~/modules/integrations/discordGateway';
import { JOBS } from '~/modules/jobs/registry';
import { joinJobs, runJobHere, startJobs } from '~/modules/jobs/runner';
import { fetchLicense } from '~/modules/license/activation';
import { liveHub } from '~/modules/live/hub';
import { syncPluginSecrets } from '~/modules/plugins/plugins.service';
import { argon2id } from './argon2';
import { coreNamed } from './cores';
import { EXTENSIONS } from '~/worker/extensions';
import { followRelay, startRelay } from './liveRelay';
import { coreOfOrg } from './route';
import { pooled, postgres } from './tunnel';

/** Where core's app listens inside the Worker: only `handleAsNodeRequest` reaches it. */
const PORT = 3400;

/** Each core has its own connections, and one organisation needs few. */
const POOL_MAX = 4;

const log = logger.child({ component: 'main' });

setBindings({
  argon2id,
  files: env.FILES,
  sendMail: ({ from, to, raw }) => env.EMAIL.send(new EmailMessage(from, to, raw)),
  runner: () => env.RUNNER.get(env.RUNNER.newUniqueId()),
  resumeAgent: (conversation) => coreNamed(coreOfOrg(conversation.orgId)).resumeAgent(conversation),
});

useExtensions(
  await Promise.all(Object.entries(EXTENSIONS).map(([name, module]) => extensionOf(name, module))),
);

/** Core's queues, and those of the extensions' schedules. */
const QUEUES = [...JOBS, ...extensionJobs()];

// Once for every core this process holds: what the app keeps for one, it keeps per host.
createApp().listen(PORT);

const connect = (stream: () => Duplex) => {
  loadSigningKeys();
  configureDb({
    ...config.data,
    // The tunnel encrypts the way to Postgres.
    ssl: false,
    stream,
    poolMax: POOL_MAX,
    applicationName: 'erxes-core',
    onIdleError: (error) => log.warn({ err: error }, 'idle database connection failed'),
  });
};

/** Starts a core that serves requests and runs the jobs the background core sends it. */
const startServing = async () => {
  connect(pooled);
  await joinJobs(QUEUES);
};

/** What the background core does besides live updates. */
const startWork = async () => {
  const role = await runtimeRole();

  if (role.bypassesRls) {
    throw new Error(
      `the database role "${role.name}" bypasses row level security: tenant isolation is off`,
    );
  }

  await syncPluginSecrets();
  await startJobs(QUEUES, {
    work: true,
    send: (orgId, name, job) => coreNamed(coreOfOrg(orgId)).runJob(name, job),
  });

  fetchLicense().catch((error: unknown) => {
    log.error({ err: error }, 'could not store the erxes license');
  });

  discordGateway().start();

  recoverAgents().catch((error: unknown) => {
    log.error({ err: error }, 'could not resume unfinished agent runs');
  });

  log.info('background core ready');
};

/**
 * Starts the one core that works for every organisation, as `src/main.ts` does in Node. It fetches
 * jobs, which each organisation's core runs, keeps the schedules, listens for live updates and
 * holds the Discord connections. The relay answers at once: other cores wait for it. `working`
 * ends when the rest has started. A pooler can't pass on the notices it listens for, so it
 * connects to Postgres itself.
 */
const startBackground = () => {
  connect(postgres);

  const relay = startRelay();

  liveHub().start({ stream: postgres });

  return { relay, working: startWork() };
};

/** Whether it has work no request waits for: a browser's stream to feed, or an agent running. */
const isBusy = () => liveHub().listenerCount('state') > 0 || runsAgents();

/** What `Core` calls, loaded with core's modules by its first call. */
export const server = {
  PORT,
  log,
  startServing,
  startBackground,
  isBusy,
  followRelay,
  liveHub,
  runJobHere,
  resumeAgent,
  agentsWork,
  closeAgents,
};

export type Server = typeof server;
