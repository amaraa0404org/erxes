import { setTimeout as sleep } from 'node:timers/promises';
import { connect } from 'cloudflare:sockets';
import { env } from 'cloudflare:workers';
import { z } from 'zod';
import { coreNamed, readName } from '~/worker/cores';
import handler, { Core as DeployedCore, type Front } from '~/worker/index';
import { NEAREST } from '~/worker/nearest';
import { BACKGROUND } from '~/worker/route';

/** The first deploy settled an hour ago. */
const FIRST = new Date(Date.parse(env.VERSION.timestamp) - 60 * 60_000).toISOString();

/** The deploy that runs, and the one whose code Cloudflare starts cores on. */
const deploys = { runs: FIRST, starts: FIRST };

/** What is wrong with a deploy's cores (`TestDeploy`). */
const faults = new Map<string, string>();

/** What the object that knows the deploys does when it is asked. */
const deploysCore = { how: 'answers' };

/** Who gets the question which core is nearest: this code, or for a while the one before it. */
const nearest = { how: 'answers' };

/** What the first object with a role does when it is asked which one has it. */
const homes = { how: 'answers' };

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
  /** Cloudflare started another copy: this one gets no alarms. */
  private isReplaced = false;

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

  override async place(mayLook?: boolean) {
    // What Cloudflare says of an object whose code has no such method.
    if (faults.get(this.code) === 'placeless')
      throw new TypeError('The RPC receiver does not implement the method "place".');

    if (homes.how === 'silent' && !readName(this.ctx.id.name).isSpare) await sleep(20_000);

    return super.place(mayLook);
  }

  override async distance() {
    const told = [...distances].find(([end]) => this.ctx.id.name?.endsWith(end));

    if (told?.[1] === -1) throw new Error('a test took Postgres away from this object');

    // One that is far answers late, too.
    return told ? sleep(told[1], told[1]) : super.distance();
  }

  override async fetch(request: Request) {
    const { pathname } = new URL(request.url);

    if (pathname === '/__crash') this.ctx.abort('a test crashed it');

    if (pathname === '/__replace') this.isReplaced = true;

    const answer = await super.fetch(request);
    // The core that answered first names its deploy, also when another one passes the answer on.
    const named = new Response(answer.body, answer);

    if (!named.headers.has('x-test-deploy')) {
      named.headers.set('x-test-deploy', this.code);
      named.headers.set('x-test-core', this.ctx.id.name ?? '');
    }

    named.headers.append('x-test-way', this.ctx.id.name ?? '');

    return named;
  }
}

/** Has a core do what the test asks of it. */
const tellCore = async (path: string, asked: URLSearchParams) => {
  const core = await coreNamed(asked.get('core') ?? '', deploys.runs);

  await core.fetch(new Request(`https://core${path}`)).catch(() => undefined);

  return new Response('told');
};

/** A deploy, with what goes wrong in it (`TestDeploy`). */
const deploy = (at: string, how: string | null) => {
  deploys.runs = at;

  if (how !== 'lags') deploys.starts = at;

  if (how) faults.set(at, how);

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
  '/__crash': (asked) => tellCore('/__crash', asked),
  '/__replace': (asked) => tellCore('/__replace', asked),
  '/__deploy': (asked) => deploy(asked.get('at') ?? '', asked.get('how')),
  '/__deploys-core': (asked) => {
    deploysCore.how = asked.get('how') ?? '';

    return new Response('noted');
  },
  '/__homes': (asked) => {
    homes.how = asked.get('how') ?? '';

    return new Response('noted');
  },
  '/__note': async (asked) => {
    const home = asked.get('home') ?? '';
    const place = asked.get('place');

    if (place) await env.PLACES.put(home, place, { expirationTtl: 60 });

    return new Response(await env.PLACES.get(home));
  },
  '/__nearest': (asked) => {
    nearest.how = asked.get('how') ?? '';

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

    if (pathname === NEAREST)
      return nearest.how === 'old' ? new Response(null, { status: 404 }) : handler.fetch(request);

    return TESTS[pathname]?.(searchParams) ?? bound.FRONT.answer(request);
  },
};
