import { env, WorkerEntrypoint } from 'cloudflare:workers';
import {
  answeringCore,
  answersCalls,
  coreNamed,
  deploysCore,
  isSettled,
  servingCore,
} from './cores';
import { findNearest, NEAREST } from './nearest';
import { BACKGROUND, coreFor } from './route';

export { Core } from './core';

const SECRETS = { jwtSecret: env.CORE_JWT_SECRET, signingKey: env.CORE_SIGNING_KEY };

/**
 * `/core/health`: 503 once the deployed core has said nothing for three minutes. Few people would
 * notice at first, because the cores before it go on (`Core.fetch`). `running`: whether the version
 * that answers has taken over and answers people's calls. Once it has settled only the first is
 * asked: whoever watches this address would keep a public core awake.
 */
const health = async () => {
  const deploy = env.VERSION.timestamp;
  const { running, isHeard } = await deploysCore().deploys();
  const isRunning = running === deploy && (isSettled(deploy) || (await answersCalls(deploy)));

  return Response.json(
    { running: isRunning, version: env.VERSION.id },
    { status: isHeard ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  );
};

/**
 * Each request goes to one of core's Durable Objects (`coreFor`), and each of those is a server as
 * `src/main.ts` starts one in Node.
 */
const answer = async (request: Request) => {
  if (new URL(request.url).pathname === '/core/health') return health();

  const role = await coreFor(request, SECRETS);
  // One that passed a stream on would stay awake for as long as the stream is open.
  const isStream = request.headers.get('accept')?.includes('text/event-stream') ?? false;
  const core = await (isStream ? servingCore : answeringCore)(role, env.VERSION.timestamp);

  return core.fetch(request);
};

/**
 * What web's Worker calls (apps/web/wrangler.jsonc). Core has no address of its own. `placement`
 * moves `fetch`, and only that, to the city of Postgres: a detour for a visitor who is elsewhere,
 * which this method saves.
 */
export class Front extends WorkerEntrypoint {
  answer(request: Request) {
    return answer(request);
  }
}

export default {
  /** Runs in the city of `placement`: core itself calls it there (`askNearest`). */
  fetch: async (request: Request) => {
    const { pathname, searchParams } = new URL(request.url);

    if (pathname === NEAREST) {
      const nearest = await findNearest(searchParams.get('home') ?? '');

      return new Response(nearest, { status: nearest === null ? 503 : 200 });
    }

    return answer(request);
  },
  /** Starts the background core after a crash or a deploy; its alarm keeps it running. */
  scheduled: async () => (await coreNamed(BACKGROUND, env.VERSION.timestamp)).wake(),
};
