import { bound, DEPLOY, hear, isBroken, isOld } from './workerEnv';
import { type DurableObjectState, env } from 'cloudflare:workers';
import { z } from 'zod';
import type { HandMessage } from '~/modules/agents/agentRun';
import type { LiveSignal } from '~/modules/live/signals';
import { type JobOutcome, orgOf, type RunningJob } from '~/modules/jobs/queues';
import handler, {
  Agent as DeployedAgent,
  Core as DeployedCore,
  JobWorker as DeployedJobWorker,
} from '~/worker/index';

export { DiscordBridge, LiveAuth } from '~/worker/index';

/** Whether the agents Cloudflare runs are other copies now: these get no alarms. */
let isReplaced = false;

/** The agents that began in this Worker since the last crash, by the names of their objects. */
const begun = new Set<string>();

export class Agent extends DeployedAgent {
  private readonly name = this.ctx.id.name ?? '';

  constructor(ctx: DurableObjectState, given: unknown) {
    super(ctx, given);
    begun.add(this.name);
  }

  protected override async worked() {
    if (isBroken) throw new Error('a test broke the agents of this deploy');

    return super.worked();
  }

  override async alarm() {
    if (isReplaced) return;

    // Cloudflare has one object of a name: one that isn't open starts on the new code.
    if (isOld() && (await this.tell([])).active === 0)
      await env.AGENT.getByName(this.name).resume();
    else await super.alarm();
  }

  /** Ends as a crash does. Its alarm stays, as on Cloudflare, unless the test takes it. */
  async crash(losesAlarm: boolean) {
    if (losesAlarm) await this.ctx.storage.deleteAlarm();

    this.ctx.abort('a test crashed it');
  }

  nextAlarm() {
    return this.ctx.storage.getAlarm();
  }
}

/** The messages the background core of an older deploy was handed. */
const handed: string[] = [];

/** One of a deploy before agents had their own objects, which still ends the turns it began. */
const isOldCore = (name = '') => name.startsWith('2020-');

export class Core extends DeployedCore {
  override async takeMessage(...[message, waits]: Parameters<HandMessage>) {
    if (!isOldCore(this.ctx.id.name)) return super.takeMessage(message, waits);

    handed.push(message.input.requestId);

    return { outcome: null };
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

const Signals = z.custom<LiveSignal[]>();

/** This deploy's own agents, whichever deploy Cloudflare would have them on. */
const agentHere = z
  .custom<{ getByName: (name: string) => Pick<Agent, 'crash' | 'nextAlarm' | 'tell'> }>()
  .parse(bound[`AGENT_${DEPLOY}`]);

const crash = async (losesAlarm: boolean) => {
  const names = [...begun];

  begun.clear();
  await Promise.allSettled(names.map((name) => agentHere.getByName(name).crash(losesAlarm)));
};

/** What tests ask of a deploy's Worker. */
const TESTS: Record<string, (request: Request, asked: URLSearchParams) => Promise<unknown>> = {
  '/__deploys': hear,
  '/__crash': (_request, asked) => crash(asked.has('loses-alarm')),
  '/__replace': async () => {
    isReplaced = true;
  },
  '/__begun': async () => [...begun],
  '/__next-alarm': (_request, asked) => agentHere.getByName(asked.get('name') ?? '').nextAlarm(),
  // As the doorbell does; null when it fails, and the doorbell would try again.
  '/__tell': async (request, asked) => {
    const agent = agentHere.getByName(asked.get('name') ?? '');
    const [told] = await Promise.allSettled([agent.tell(Signals.parse(await request.json()))]);

    return told.status === 'fulfilled' ? told.value : null;
  },
  '/__handed': async () => handed,
  // What a background core of this deploy hears each half minute.
  '/__turn': () =>
    env.CORE.getByName('deploys').announce({
      deploy: env.VERSION.timestamp,
      byCron: false,
      works: true,
    }),
};

export default {
  ...handler,
  fetch: async (request: Request, bindings: unknown, context: unknown) => {
    const { pathname, searchParams } = new URL(request.url);
    const test = TESTS[pathname];

    return test
      ? Response.json((await test(request, searchParams)) ?? null)
      : handler.fetch(request, bindings, context);
  },
};
