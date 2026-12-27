import type { Duplex } from 'node:stream';
import { EmailMessage } from 'cloudflare:email';
import { env } from 'cloudflare:workers';
import { closeDb, configureDb, type Host, runtimeRole } from '@erxes/core-db';
import { createApp } from '~/app';
import { config } from '~/config';
import { extensionJobs } from '~/extensions/jobs';
import { useExtensions } from '~/extensions/extensions';
import { extensionOf } from '~/extensions/loadExtensions';
import { setBindings } from '~/lib/platform';
import { loadSigningKeys } from '~/lib/signing';
import { logger } from '~/logger';
import { awaitsAgents, type HandMessage, takeMessage } from '~/modules/agents/agentRun';
import { runsAgents } from '~/modules/agents/host';
import { recoverAgents, resumeAgent } from '~/modules/agents/recovery';
import { discordGateway } from '~/modules/integrations/discordGateway';
import { JOBS } from '~/modules/jobs/registry';
import { joinJobs, runJobHere, startJobs, stopJobs } from '~/modules/jobs/runner';
import { fetchLicense } from '~/modules/license/activation';
import { liveHub } from '~/modules/live/hub';
import { syncPluginSecrets } from '~/modules/plugins/plugins.service';
import { argon2id } from './argon2';
import { backgroundWork } from './backgroundWork';
import { objectNamed, ownName, readName, servingCore } from './cores';
import { EXTENSIONS } from '~/worker/extensions';
import { followRelay, startRelay } from './liveRelay';
import { coreOfOrg } from './route';
import { pooled, postgres } from './tunnel';

/** Where core's app listens inside the Worker: only `handleAsNodeRequest` reaches it. */
const PORT = 3400;

/** Each core has its own connections, and one organisation needs few. */
const POOL_MAX = 4;

const log = logger.child({ component: 'main' });

/** The core a lease names, before the id of the conversation it opened (`AgentDatabase`). */
const agentServer = (owner: string) => {
  const name = owner.slice(0, owner.lastIndexOf(':'));

  return readName(name).deploy === null || name === ownName()
    ? null
    : (...handed: Parameters<HandMessage>) => objectNamed(name).takeMessage(...handed);
};

setBindings({
  argon2id,
  files: env.FILES,
  sendMail: ({ from, to, raw }) => env.EMAIL.send(new EmailMessage(from, to, raw)),
  runner: () => env.RUNNER.get(env.RUNNER.newUniqueId()),
  resumeAgent: async (conversation) =>
    (await servingCore(coreOfOrg(conversation.orgId))).resumeAgent(conversation),
  server: ownName,
  agentServer,
  countFailure: ({ orgId, path, code }) =>
    env.FAILURES?.writeDataPoint({ indexes: [orgId], blobs: [path, code] }),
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

/** What the background core does besides live updates (`backgroundWork`). */
const startWork = async () => {
  connect(postgres);

  const role = await runtimeRole();

  if (role.bypassesRls) {
    throw new Error(
      `the database role "${role.name}" bypasses row level security: tenant isolation is off`,
    );
  }

  await syncPluginSecrets();
  await startJobs(QUEUES, {
    work: true,
    send: async (orgId, name, job) => (await servingCore(coreOfOrg(orgId))).runJob(name, job),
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

/** How long the longest job may take (`loyalty.daily`): nothing cuts a core off sooner after a deploy. */
const LONGEST_JOB_MS = 60 * 60_000;

/** Fetches no more jobs, lets the ones in progress end, then disconnects. */
const stopWork = async () => {
  discordGateway().stop();
  await stopJobs(LONGEST_JOB_MS);
  await closeDb();
};

/**
 * Starts the one core that works for every organisation, as `src/main.ts` does in Node. It listens
 * for live updates, which the relay sends to the others: they wait for it, so it answers at once.
 * `work` is the rest: it fetches jobs, which each organisation's core runs, or this one those that
 * run `anywhere` (plugins' jobs and events), keeps the schedules and holds the Discord connections. `newHost` makes what each shift of it keeps its state in. A
 * pooler can't pass on the notices it listens for, so it connects to Postgres itself.
 */
const startBackground = (newHost: () => Host) => {
  connect(postgres);

  const relay = startRelay();

  liveHub().start({ stream: postgres });

  // It answers people too, while the core they call starts (`awakeCore`).
  joinJobs(QUEUES).catch((error: unknown) => {
    log.error({ err: error }, 'the background core can add no jobs for the people it answers');
  });

  return { relay, work: backgroundWork(server, newHost) };
};

/** Ends what `startBackground` started, once its work is over and no core follows it. */
const stopBackground = async () => {
  await liveHub().stop();
  await closeDb();
};

/** Whether agents run here, or somebody waits here for one that runs in another core. */
const hasAgents = () => runsAgents() || awaitsAgents();

/** Whether it has work no request waits for: a browser's stream to feed, or an agent. */
const isBusy = () => liveHub().listenerCount('state') > 0 || hasAgents();

/** What `Core` calls, loaded with core's modules by its first call. */
export const server = {
  PORT,
  log,
  startServing,
  startBackground,
  stopBackground,
  startWork,
  stopWork,
  isBusy,
  hasAgents,
  followRelay,
  liveHub,
  runJobHere,
  resumeAgent,
  takeMessage,
};

export type Server = typeof server;
