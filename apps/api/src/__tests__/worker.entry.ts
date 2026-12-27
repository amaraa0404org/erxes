import { setTimeout as sleep } from 'node:timers/promises';
import { connect } from 'cloudflare:sockets';
import { env } from 'cloudflare:workers';
import { coreNamed } from '~/worker/cores';
import handler, { Core as DeployedCore } from '~/worker/index';
import { BACKGROUND } from '~/worker/route';

/** The first deploy settled an hour ago. */
const FIRST = new Date(Date.parse(env.VERSION.timestamp) - 60 * 60_000).toISOString();

/** The deploy that runs, and the one whose code Cloudflare starts cores on. */
const deploys = { runs: FIRST, starts: FIRST };

/** What is wrong with a deploy's cores (`TestDeploy`). */
const faults = new Map<string, string>();

/** What the object that knows the deploys does when it is asked. */
const deploysCore = { how: 'answers' };

/** Cores Cloudflare started another copy of: these get no alarms, also when they sleep in between. */
const replaced = new Set<string>();

let isStarting = false;

Object.assign(env, {
  // The tunnel to Postgres exists only on Cloudflare: here the Worker reaches it directly.
  POSTGRES: { connect },
  POOLER: { connect },
  VERSION: {
    get id() {
      return `version of ${deploys.runs}`;
    },
    get timestamp() {
      return isStarting ? deploys.starts : deploys.runs;
    },
  },
});

export class Core extends DeployedCore {
  private readonly code = deploys.starts;
  private readonly id = crypto.randomUUID();

  private get isReplaced() {
    return replaced.has(this.ctx.id.name ?? '');
  }

  constructor(...args: ConstructorParameters<typeof DeployedCore>) {
    isStarting = true;
    super(...args);
    isStarting = false;
  }

  protected override async load() {
    const fault = faults.get(this.code);
    const isBackground = this.ctx.id.name?.endsWith(BACKGROUND) ?? false;

    if (fault === 'broken' || (fault === 'half-broken' && !isBackground))
      throw new Error('a test broke this deploy');

    if (fault === 'sleepy' && this.ctx.id.name?.includes('/org:')) await sleep(3000);

    return super.load();
  }

  override async prepare() {
    const fault = faults.get(this.code);

    if (fault === 'slow') await sleep(1000);

    if (fault === 'silent') await sleep(20_000);

    return super.prepare();
  }

  override async deploys() {
    if (deploysCore.how === 'fails') throw new Error('a test broke the object that knows deploys');

    if (deploysCore.how === 'hangs') await sleep(20_000);

    return super.deploys();
  }

  override async alarm() {
    if (!this.isReplaced) await super.alarm();
  }

  override async wake() {
    if (!this.isReplaced) await super.wake();
  }

  override async fetch(request: Request) {
    const { pathname } = new URL(request.url);

    if (pathname === '/__crash') this.ctx.abort('a test crashed it');

    if (pathname === '/__replace') replaced.add(this.ctx.id.name ?? '');

    const answer = await super.fetch(request);
    // The core that answered first names its deploy, also when another one passes the answer on.
    const named = new Response(answer.body, answer);

    if (!named.headers.has('x-test-deploy')) {
      named.headers.set('x-test-deploy', this.code);
      named.headers.set('x-test-core', this.ctx.id.name ?? '');
      named.headers.set('x-test-copy', this.id);
    }

    return named;
  }
}

/** Has a core do what the test asks of it. */
const tellCore = async (path: string, asked: URLSearchParams) => {
  await coreNamed(asked.get('core') ?? '', asked.get('of') ?? deploys.runs)
    .fetch(new Request(`https://core${path}`))
    .catch(() => undefined);

  return new Response('told');
};

/** A deploy, with what goes wrong in it (`TestDeploy`). */
const deploy = (at: string, how: string | null) => {
  deploys.runs = at;

  if (how !== 'lags') deploys.starts = at;

  if (how) faults.set(at, how);

  return new Response('deployed');
};

const TESTS: Record<string, (asked: URLSearchParams) => Response | Promise<Response>> = {
  '/__crash': (asked) => tellCore('/__crash', asked),
  '/__replace': (asked) => tellCore('/__replace', asked),
  '/__is-up': async (asked) =>
    Response.json(await coreNamed(asked.get('core') ?? '', deploys.runs).isUp()),
  '/__deploy': (asked) => deploy(asked.get('at') ?? '', asked.get('how')),
  '/__deploys-core': (asked) => {
    deploysCore.how = asked.get('how') ?? '';

    return new Response('noted');
  },
};

export default {
  ...handler,
  fetch: async (request: Request) => {
    const { pathname, searchParams } = new URL(request.url);

    return TESTS[pathname]?.(searchParams) ?? handler.fetch(request);
  },
};
