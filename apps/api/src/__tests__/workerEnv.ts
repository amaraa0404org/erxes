import { setTimeout as sleep } from 'node:timers/promises';
import { connect } from 'cloudflare:sockets';
import { env } from 'cloudflare:workers';
import { z } from 'zod';
import type { CoreEnv } from '~/worker/bindings';
import { agentsOf, ToldDeploys, UNTOLD } from './workerDeployed';

/** `TEST_DEPLOY`: which deploy's Worker this is. Each deploy of a test is one, with its own isolates. */
export const bound = z
  .looseObject({ TEST_DEPLOY: z.coerce.number(), TEST_BROKEN: z.string() })
  .parse(env);

/** Which of the test's deploys this Worker is, from 0. */
export const DEPLOY = bound.TEST_DEPLOY;

export const isBroken = bound.TEST_BROKEN === 'true';

/** What the test did so far; the front (`./workerFront.entry.ts`) tells every deploy's Worker. */
let told = UNTOLD;

export const hear = async (request: Request) => {
  told = ToldDeploys.parse(await request.json());
};

/** Whether another deploy runs since. */
export const isOld = () => told.times.length - 1 > DEPLOY;

const Cores = z.custom<CoreEnv['CORE']>();

const Doorbells = z.custom<CoreEnv['DOORBELL']>();

const doorbellFault = async () => {
  if (told.doorbell === 'fails') throw new Error('a test broke the doorbell');

  if (told.doorbell === 'hangs') await sleep(60_000);
};

/** The doorbell as an agent finds it. */
const doorbellNamed: CoreEnv['DOORBELL']['getByName'] = (...args) => {
  const doorbell = Doorbells.parse(bound['DOORBELL']).getByName(...args);

  return {
    watchRoom: async (...watched) => {
      await doorbellFault();

      return doorbell.watchRoom(...watched);
    },
    unwatchRoom: async (name) => {
      await doorbellFault();
      await doorbell.unwatchRoom(name);
    },
  };
};

Object.assign(env, {
  // The tunnel to Postgres exists only on Cloudflare: here the Worker reaches it directly.
  POSTGRES: { connect },
  // One namespace over all deploys, as on Cloudflare.
  CORE: Cores.parse(bound['CORE_0']),
  AGENT: agentsOf(bound, () => told),
  DOORBELL: { getByName: doorbellNamed },
  VERSION: {
    get id() {
      return `version of ${this.timestamp}`;
    },
    get timestamp() {
      return told.times[bound.TEST_DEPLOY] ?? '';
    },
  },
});
