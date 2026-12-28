import { connect } from 'cloudflare:sockets';
import { env } from 'cloudflare:workers';
import { z } from 'zod';
import type { CoreEnv } from '~/worker/bindings';
import { BACKGROUND, readName } from '~/worker/cores';
import { type TestDeploys, ToldDeploys } from './workerDeployed';

/** `TEST_DEPLOY`: which deploy's Worker this is. Each deploy of a test is one, with its own isolates. */
const bound = z.looseObject({ TEST_DEPLOY: z.coerce.number(), TEST_BROKEN: z.string() }).parse(env);

/** Which of the test's deploys this Worker is, from 0. */
export const DEPLOY = bound.TEST_DEPLOY;

export const isBroken = bound.TEST_BROKEN === 'true';

/** What the test did so far; the front (`./workerFront.entry.ts`) tells every deploy's Worker. */
let told: TestDeploys = { times: [new Date(0).toISOString()], lags: null, deploysCore: 'answers' };

export const hear = async (request: Request) => {
  told = ToldDeploys.parse(await request.json());
};

export const howDeploysCoreIs = () => told.deploysCore;

const Namespace = z.custom<CoreEnv['CORE']>();

/** The Worker whose code Cloudflare starts an object on: its own deploy's, or lagging the one before. */
const startsOn = (name: string) => {
  const { deploy, role } = readName(name);
  const index = told.times.findIndex((time) => time === deploy);

  if (role !== BACKGROUND || index < 0) return 0;

  return told.lags === index ? index - 1 : index;
};

Object.assign(env, {
  // The tunnel to Postgres exists only on Cloudflare: here the Worker reaches it directly.
  POSTGRES: { connect },
  // One namespace over all deploys, as on Cloudflare.
  CORE: {
    getByName: (...[name, options]: Parameters<CoreEnv['CORE']['getByName']>) =>
      Namespace.parse(bound[`CORE_${startsOn(name)}`]).getByName(name, options),
  },
  VERSION: {
    get id() {
      return `version of ${this.timestamp}`;
    },
    get timestamp() {
      return told.times[bound.TEST_DEPLOY] ?? '';
    },
  },
});
