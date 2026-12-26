import { env } from 'cloudflare:workers';
import { coreNamed, deploysCore, servingCore } from './cores';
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
 * Core on Cloudflare Workers. Each request goes to one of core's Durable Objects (`coreFor`), and
 * each of those is a server as `src/main.ts` starts one in Node. It has no address of its own:
 * web's Worker is bound to it (apps/web/wrangler.jsonc).
 */
export default {
  fetch: async (request: Request) => {
    if (new URL(request.url).pathname === '/core/health') return health();

    const role = await coreFor(request, SECRETS);
    const core = await servingCore(role, env.VERSION.timestamp);

    return core.fetch(request);
  },
  /** Starts the background core after a crash or a deploy; its alarm keeps it running. */
  scheduled: () => coreNamed(BACKGROUND, env.VERSION.timestamp).wake(),
};
