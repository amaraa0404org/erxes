import { connect } from 'cloudflare:sockets';
import { type DurableObjectState, env } from 'cloudflare:workers';
import { z } from 'zod';
import type { DoorbellEnv } from '~/worker/doorbell/bindings';
import handler, { Doorbell as DeployedDoorbell } from '~/worker/doorbell/index';
import { type TestDeploys, ToldDeploys } from './workerDeployed';

const bound = z.looseObject({}).parse(env);

const Jobs = z.custom<DoorbellEnv['JOBS']>();

/** What the test did so far; the front (`./workerFront.entry.ts`) tells it. */
let told: TestDeploys = { times: [new Date(0).toISOString()], lags: null, deploysCore: 'answers' };

/** Whether the doorbell Cloudflare runs is another copy now: this one gets no alarms. */
let isReplaced = false;

/** `JobWorker` of the deploy that runs, as the binding reaches on Cloudflare. */
const live = () => Jobs.parse(bound[`JOBS_${told.times.length - 1}`]);

export class Doorbell extends DeployedDoorbell {
  constructor(ctx: DurableObjectState, given: DoorbellEnv) {
    super(ctx, {
      ...given,
      // The tunnel to Postgres exists only on Cloudflare: here the Worker reaches it directly.
      POSTGRES: { connect },
      JOBS: {
        version: () => live().version(),
        queues: () => live().queues(),
        runJob: (name, job) => live().runJob(name, job),
      },
    });
  }

  override async alarm() {
    if (!isReplaced) await super.alarm();
  }

  override async wake() {
    if (!isReplaced) await super.wake();
  }

  async crash() {
    this.ctx.abort('a test crashed it');
  }
}

const Doorbells = z.custom<{ getByName: (name: string) => Doorbell }>();

export default {
  ...handler,
  fetch: async (request: Request, given: DoorbellEnv) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/__deploys') told = ToldDeploys.parse(await request.json());
    else if (pathname === '/__replace') isReplaced = true;
    else if (pathname === '/__crash')
      await Promise.allSettled([Doorbells.parse(bound.DOORBELL).getByName('doorbell').crash()]);
    else return handler.fetch(request, given);

    return Response.json(null);
  },
};
