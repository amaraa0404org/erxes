import { EmailMessage } from 'cloudflare:email';
import { env, waitUntil } from 'cloudflare:workers';
import { closeDb, configureDb } from '@erxes/core-db';
import { createApp } from '~/app';
import { extensionJobs } from '~/extensions/jobs';
import { useExtensions } from '~/extensions/extensions';
import { extensionOf } from '~/extensions/loadExtensions';
import { setBindings } from '~/lib/platform';
import { refuseBypassingRole } from '~/lib/runtimeRole';
import { newServer } from '~/lib/serverState';
import { loadSigningKeys } from '~/lib/signing';
import { logger } from '~/logger';
import {
  awaitsAgents,
  type HandMessage,
  submitMessage,
  takeMessage,
} from '~/modules/agents/agentRun';
import { runsAgents } from '~/modules/agents/host';
import { recoverAgents } from '~/modules/agents/recovery';
import { discordGateway } from '~/modules/integrations/discordGateway';
import { JOBS } from '~/modules/jobs/registry';
import { joinJobs, startJobs, stopJobs } from '~/modules/jobs/runner';
import { fetchLicense } from '~/modules/license/activation';
import { serverHub } from '~/modules/live/hub';
import { hasStreams } from '~/modules/live/openEvents';
import { syncPluginSecrets } from '~/modules/plugins/plugins.service';
import { argon2id } from './argon2';
import { backgroundWork } from './backgroundWork';
import { backgroundCore, backgroundName, objectNamed, readName } from './cores';
import { EXTENSIONS } from '~/worker/extensions';
import { serveApp } from './serveApp';
import { backgroundDb, postgres, requestDb } from './tunnel';

/** Where core's app listens inside the Worker: only the Worker reaches it. */
const PORT = 3400;

const log = logger.child({ component: 'main' });

/** The background core a lease names, before the id of the conversation it opened (`AgentDatabase`). */
const agentServer = (owner: string) => {
  const name = owner.slice(0, owner.lastIndexOf(':'));

  return readName(name).deploy === null || name === backgroundName()
    ? null
    : (...handed: Parameters<HandMessage>) => objectNamed(name).takeMessage(...handed);
};

setBindings({
  argon2id,
  files: env.FILES,
  sendMail: ({ from, to, raw }) => env.EMAIL.send(new EmailMessage(from, to, raw)),
  runner: () => env.RUNNER.get(env.RUNNER.newUniqueId()),
  waitUntil,
  submitMessage: async (message, waits) => (await backgroundCore()).submitMessage(message, waits),
  server: backgroundName,
  agentServer,
  countFailure: ({ orgId, path, code }) =>
    env.FAILURES?.writeDataPoint({ indexes: [orgId], blobs: [path, code] }),
});

useExtensions(
  await Promise.all(Object.entries(EXTENSIONS).map(([name, module]) => extensionOf(name, module))),
);

/** Core's queues, and those of the extensions' schedules. */
const QUEUES = [...JOBS, ...extensionJobs()];

/** The app, which this Worker's requests and the background core answer with. */
export const app = serveApp({
  server: createApp().listen(PORT),
  port: PORT,
  database: () => requestDb('erxes-core'),
  prepare: async () => {
    loadSigningKeys();
    await Promise.all([refuseBypassingRole(), joinJobs()]);
  },
});

/** What the background core does besides answering calls (`backgroundWork`). */
const startWork = async () => {
  await refuseBypassingRole();
  await syncPluginSecrets();
  await startJobs(QUEUES, { work: true });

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

/** Fetches no more jobs, and lets the ones in progress end. */
const stopWork = async () => {
  discordGateway().stop();
  await stopJobs(LONGEST_JOB_MS);
};

/**
 * Starts the one core that works for every organisation, as `src/main.ts` does in Node. It listens
 * for live updates from the start, for the browsers' streams it feeds; `work` is the rest. A pooler
 * can't pass on the notices it listens for, so it connects to Postgres itself.
 */
const startBackground = async () => {
  newServer();
  loadSigningKeys();
  configureDb(backgroundDb());
  serverHub().start({ stream: postgres });
  // Until `startWork`, what it answers adds jobs with this.
  await joinJobs().catch((error: unknown) => {
    log.error({ err: error }, 'the background core can add no jobs yet');
  });

  return backgroundWork(server);
};

/** Another background core runs now: browsers' streams end, to open there, and idle agents close. */
const moveAway = () => serverHub().emit('moved');

/** Ends what `startBackground` started, once its work is over and nobody waits for it. */
const stopBackground = async () => {
  moveAway();
  await serverHub().stop();
  await closeDb();
};

/** Whether something here goes on after its call: a browser's stream, or an agent. */
const isBusy = () => hasStreams() || runsAgents() || awaitsAgents();

/** What `Core` calls, loaded with core's modules by its first call. */
export const server = {
  PORT,
  log,
  startBackground,
  stopBackground,
  startWork,
  stopWork,
  isBusy,
  moveAway,
  submitMessage,
  takeMessage,
};

export type Server = typeof server;
