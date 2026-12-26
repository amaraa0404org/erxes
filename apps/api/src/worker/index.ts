import { env, WorkerEntrypoint } from 'cloudflare:workers';
import { answeringCore, coreNamed, deploysCore } from './cores';
import { findNearest, NEAREST } from './nearest';
import { BACKGROUND, coreFor } from './route';

export { Core } from './core';

const SECRETS = { jwtSecret: env.CORE_JWT_SECRET, signingKey: env.CORE_SIGNING_KEY };

/**
 * `/core/health`: 503 once the deployed core has said nothing for three minutes. Few people would
 * notice at first, because the cores before it go on (`Core.fetch`). `running`: whether the version
 * that answers has taken over.
 */
const health = async () => {
  const { running, isHeard } = await deploysCore().deploys();

  return Response.json(
    { running: running === env.VERSION.timestamp, version: env.VERSION.id },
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
  const core = await answeringCore(role, env.VERSION.timestamp);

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

    if (pathname === NEAREST)
      return new Response(await findNearest(searchParams.get('home') ?? ''));

    return answer(request);
  },
  /** Starts the background core after a crash or a deploy; its alarm keeps it running. */
  scheduled: async () => (await coreNamed(BACKGROUND, env.VERSION.timestamp)).wake(),
};
