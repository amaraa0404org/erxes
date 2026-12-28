import { hear, howDeploysCoreIs, isBroken } from './workerEnv';
import { setTimeout as sleep } from 'node:timers/promises';
import { env } from 'cloudflare:workers';
import { backgroundName, objectNamed } from '~/worker/cores';
import handler, { Core as DeployedCore } from '~/worker/index';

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
