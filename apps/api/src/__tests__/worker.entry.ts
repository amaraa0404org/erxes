import { setTimeout as sleep } from 'node:timers/promises';
import { connect } from 'cloudflare:sockets';
import { env } from 'cloudflare:workers';
import { z } from 'zod';
import { coreNamed } from '~/worker/cores';
import handler, { Core as DeployedCore, type Front } from '~/worker/index';
import { NEAREST } from '~/worker/nearest';
import { coreOfOrg } from '~/worker/route';

/** The first deploy settled an hour ago. */
const FIRST = new Date(Date.parse(env.VERSION.timestamp) - 60 * 60_000).toISOString();

/** The deploy that runs, and the one whose code Cloudflare starts cores on. */
const deploys = { runs: FIRST, starts: FIRST };

/** The deploys whose cores can't start. */
const broken = new Set<string>();

/** What the object that knows the deploys does when it is asked. */
const deploysCore = { how: 'answers' };

/** How far each object is from Postgres, by the end of its name; measured when no end fits. */
const distances = new Map<string, number>();

const Distances = z.record(z.string(), z.number());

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

  constructor(...args: ConstructorParameters<typeof DeployedCore>) {
    isStarting = true;
    super(...args);
    isStarting = false;
  }

  protected override async load() {
    if (broken.has(this.code)) throw new Error('a test broke this deploy');

    return super.load();
  }

  override async deploys() {
    if (deploysCore.how === 'fails') throw new Error('a test broke the object that knows deploys');

    if (deploysCore.how === 'hangs') await sleep(20_000);

    return super.deploys();
  }

  override async distance() {
    const told = [...distances].find(([end]) => this.ctx.id.name?.endsWith(end));

    if (told?.[1] === -1) throw new Error('a test took Postgres away from this object');

    return told ? told[1] : super.distance();
  }

  override async fetch(request: Request) {
    if (new URL(request.url).pathname === '/__crash') this.ctx.abort('a test crashed it');

    const answer = await super.fetch(request);
    // The core that answered first names its deploy, also when another one passes the answer on.
    const named = new Response(answer.body, answer);

    if (!named.headers.has('x-test-deploy')) {
      named.headers.set('x-test-deploy', this.code);
      named.headers.set('x-test-core', this.ctx.id.name ?? '');
    }

    return named;
  }
}

const crash = async (orgId: string) => {
  const core = await coreNamed(coreOfOrg(orgId), deploys.runs);

  await core.fetch(new Request('https://core/__crash')).catch(() => undefined);

  return new Response('crashed');
};

/**
 * A deploy. `lags`: Cloudflare still starts cores on the code of the one before. `broken`: its
 * cores can't start.
 */
const deploy = (at: string, how: string | null) => {
  deploys.runs = at;

  if (how !== 'lags') deploys.starts = at;

  if (how === 'broken') broken.add(at);

  return new Response('deployed');
};

/** Says how far objects are: `/3` for each one whose name ends so, -1 for out of reach. */
const setDistances = async (request: Request) => {
  distances.clear();

  for (const [end, ms] of Object.entries(Distances.parse(await request.json())))
    distances.set(end, ms);

  return new Response('noted');
};

const TESTS: Record<string, (asked: URLSearchParams) => Response | Promise<Response>> = {
  '/__crash': (asked) => crash(asked.get('org') ?? ''),
  '/__deploy': (asked) => deploy(asked.get('at') ?? '', asked.get('how')),
  '/__deploys-core': (asked) => {
    deploysCore.how = asked.get('how') ?? '';

    return new Response('noted');
  },
};

export { Front } from '~/worker/index';

export default {
  ...handler,
  /** Core gets a call as web's Worker makes it; its own go to `fetch`. */
  fetch: async (request: Request, bound: { FRONT: Front }) => {
    const { pathname, searchParams } = new URL(request.url);

    if (pathname === '/__distances') return setDistances(request);

    if (pathname === NEAREST) return handler.fetch(request);

    return TESTS[pathname]?.(searchParams) ?? bound.FRONT.answer(request);
  },
};
