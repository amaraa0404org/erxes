import { type DurableObjectState, env } from 'cloudflare:workers';
import { z } from 'zod';
import type { LiveEnv } from '~/worker/live/bindings';
import handler, { Live as DeployedLive } from '~/worker/live/index';

/** How often each room began: once more after it slept. */
const begun = new Map<string, number>();

/** What the test asks of one room. */
interface TestRoom {
  /** Its check now, with a clock that is `ahead` by so many milliseconds. */
  check: (ahead: number) => Promise<void>;
  /** When it checks next; asking keeps it awake. */
  nextCheck: () => Promise<number | null>;
  /** What Cloudflare keeps with each of its WebSockets. */
  kept: () => Promise<string>;
  crash: () => Promise<void>;
}

export class Live extends DeployedLive implements TestRoom {
  constructor(ctx: DurableObjectState, bound: LiveEnv) {
    super(ctx, bound);

    const { name = '' } = ctx.id;

    begun.set(name, (begun.get(name) ?? 0) + 1);
  }

  async check(ahead: number) {
    const now = Date.now;

    Date.now = () => now() + ahead;

    try {
      await this.alarm();
    } finally {
      Date.now = now;
    }
  }

  nextCheck() {
    return this.ctx.storage.getAlarm();
  }

  async kept() {
    return JSON.stringify(this.ctx.getWebSockets().map((socket) => socket.deserializeAttachment()));
  }

  async crash() {
    this.ctx.abort('a test crashed it');
  }
}

const Rooms = z.custom<{ getByName: (name: string) => TestRoom }>();

const { LIVE } = z.looseObject({ LIVE: Rooms }).parse(env);

const TESTS: Record<string, (name: string, ahead: number) => Promise<unknown>> = {
  '/begun': async (name) => begun.get(name) ?? 0,
  '/check': (name, ahead) => LIVE.getByName(name).check(ahead),
  '/next-check': (name) => LIVE.getByName(name).nextCheck(),
  '/kept': (name) => LIVE.getByName(name).kept(),
  '/crash': async (name) => {
    await Promise.allSettled([LIVE.getByName(name).crash()]);
  },
};

export default {
  ...handler,
  fetch: async (request: Request) => {
    const { pathname, searchParams } = new URL(request.url);
    const test = TESTS[pathname];

    return test
      ? Response.json(
          (await test(searchParams.get('room') ?? '', Number(searchParams.get('ahead')))) ?? null,
        )
      : handler.fetch();
  },
};
