import { DEPLOY, hear, howDeploysCoreIs, isBroken } from './workerEnv';
import { setTimeout as sleep } from 'node:timers/promises';
import { env } from 'cloudflare:workers';
import { z } from 'zod';
import { type JobOutcome, orgOf, type RunningJob } from '~/modules/jobs/queues';
import { backgroundName, objectNamed } from '~/worker/cores';
import handler, { Core as DeployedCore, JobWorker as DeployedJobWorker } from '~/worker/index';

export { LiveAuth } from '~/worker/index';

/** Whether the background core Cloudflare runs is another copy now: this one gets no alarms. */
let isReplaced = false;

export class Core extends DeployedCore {
  protected override async load() {
    if (isBroken) throw new Error('a test broke this deploy');

    return super.load();
  }

  override async deploys() {
    if (howDeploysCoreIs() === 'fails')
      throw new Error('a test broke the object that knows deploys');

    if (howDeploysCoreIs() === 'hangs') await sleep(20_000);

    return super.deploys();
  }

  override async alarm() {
    if (!isReplaced) await super.alarm();
  }

  override async wake() {
    if (!isReplaced) await super.wake();
  }

  override async fetch(request: Request) {
    if (new URL(request.url).pathname === '/__crash') this.ctx.abort('a test crashed it');

    const answer = await super.fetch(request);
    const named = new Response(answer.body, answer);

    named.headers.set('x-test-deploy', env.VERSION.timestamp);

    return named;
  }
}

const NoOutcome = z.custom<JobOutcome>();

/** The tests' queues, once they are among core's. */
const testJobs = async () => {
  const [jobs, { JOBS }] = await Promise.all([
    import('./workerJobs'),
    import('~/modules/jobs/registry'),
  ]);

  const added =
    DEPLOY > 0 ? [...jobs.TEST_JOBS, ...jobs.laterJob.queues] : [...jobs.TEST_JOBS, jobs.EARLIER];

  JOBS.push(...added.filter((item) => !JOBS.includes(item)));

  return jobs;
};

/** Core's own, with the queues of `./workerJobs.ts` beside them. */
export class JobWorker extends DeployedJobWorker {
  override async queues() {
    await testJobs();

    return super.queues();
  }

  override async runJob(name: string, job: RunningJob): Promise<JobOutcome> {
    const { faultOf, closed } = await testJobs();
    const fault = faultOf(job);

    if (fault === 'throws') throw new Error('a test broke this call');

    if (fault === 'silent') return NoOutcome.parse(undefined);

    if (fault === 'killed-when-closed')
      await closed(orgOf(job) ?? '', (await import('~/worker/tunnel')).requestDb('erxes-test'));

    if (fault) {
      this.ctx.abort('a test stopped this Worker');
      await new Promise(() => {});
    }

    return super.runJob(name, job);
  }
}

const background = () => objectNamed(backgroundName());

/** What tests ask of a deploy's Worker. */
const TESTS: Record<string, (request: Request) => Promise<unknown>> = {
  '/__deploys': hear,
  '/__crash': (request) =>
    background()
      .fetch(request)
      .catch(() => undefined),
  '/__replace': async () => {
    isReplaced = true;
  },
  '/__is-up': () => background().isUp(),
};

export default {
  ...handler,
  fetch: async (request: Request, bindings: unknown, context: unknown) => {
    const test = TESTS[new URL(request.url).pathname];

    return test
      ? Response.json((await test(request)) ?? null)
      : handler.fetch(request, bindings, context);
  },
};
