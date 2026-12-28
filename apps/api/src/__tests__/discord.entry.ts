import { type DurableObjectState, env } from 'cloudflare:workers';
import { z } from 'zod';
import type { DiscordCore, DiscordEnv } from '~/worker/discord/bindings';
import handler, { Discord as DeployedDiscord } from '~/worker/discord/index';
import { ToldDeploys, UNTOLD } from './workerDeployed';

const bound = z.looseObject({}).parse(env);

const Bridge = z.custom<DiscordCore>();

/** What the test did so far; the front (`./workerFront.entry.ts`) tells it. */
let told = UNTOLD;

/** Whether the object Cloudflare runs is another copy now: this one gets no alarms. */
let isReplaced = false;

/** `DiscordBridge` of the deploy that runs, as the binding reaches on Cloudflare. */
const live = () => Bridge.parse(bound[`CORE_${told.times.length - 1}`]);

export class Discord extends DeployedDiscord {
  constructor(ctx: DurableObjectState, given: DiscordEnv) {
    super(ctx, {
      ...given,
      CORE: {
        loadTargets: () => live().loadTargets(),
        publish: (targets, event) => live().publish(targets, event),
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

  nextAlarm() {
    return this.ctx.storage.getAlarm();
  }
}

const { DISCORD } = z
  .looseObject({
    DISCORD: z.custom<{ getByName: (name: string) => Pick<Discord, 'crash' | 'nextAlarm'> }>(),
  })
  .parse(env);

export default {
  ...handler,
  fetch: async (request: Request, given: DiscordEnv) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/__deploys') told = ToldDeploys.parse(await request.json());
    else if (pathname === '/__replace') isReplaced = true;
    else if (pathname === '/__next-alarm')
      return Response.json(await DISCORD.getByName('discord').nextAlarm());
    else if (pathname === '/__crash')
      await Promise.allSettled([DISCORD.getByName('discord').crash()]);
    else return handler.fetch(request, given);

    return Response.json(null);
  },
};
