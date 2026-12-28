import { closeDb, configureDb } from '@erxes/core-db';
import { createApp } from '~/app';
import { refuseBypassingRole } from '~/lib/runtimeRole';
import { newServer } from '~/lib/serverState';
import { loadSigningKeys } from '~/lib/signing';
import { logger } from '~/logger';
import { awaitsAgents, submitMessage, takeMessage } from '~/modules/agents/agentRun';
import { runsAgents } from '~/modules/agents/host';
import { recoverAgents } from '~/modules/agents/recovery';
import { discordGateway } from '~/modules/integrations/discordGateway';
import { joinJobs } from '~/modules/jobs/runner';
import { fetchLicense } from '~/modules/license/activation';
import { serverHub } from '~/modules/live/hub';
import { hasStreams } from '~/modules/live/openEvents';
import { syncPluginSecrets } from '~/modules/plugins/plugins.service';
import { backgroundWork } from './backgroundWork';
import { prepareCore } from './bindCore';
import { serveApp } from './serveApp';
import { backgroundDb, postgres, requestDb } from './tunnel';

/** Where core's app listens inside the Worker: only the Worker reaches it. */
const PORT = 3400;

const log = logger.child({ component: 'main' });

/** The app, which this Worker's requests and the background core answer with. */
export const app = serveApp({
  server: createApp().listen(PORT),
  port: PORT,
  database: () => requestDb('erxes-core'),
  prepare: prepareCore,
});

/** What the background core does besides answering calls (`backgroundWork`). */
const startWork = async () => {
  await refuseBypassingRole();
  await joinJobs();
  await syncPluginSecrets();

  fetchLicense().catch((error: unknown) => {
    log.error({ err: error }, 'could not store the erxes license');
  });

  discordGateway().start();

  recoverAgents().catch((error: unknown) => {
    log.error({ err: error }, 'could not resume unfinished agent runs');
  });

  log.info('background core ready');
};

const stopWork = async () => discordGateway().stop();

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
  // What agents and streams add jobs with: `JobWorker` runs them.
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
  recoverAgents,
  submitMessage,
  takeMessage,
};

export type Server = typeof server;
