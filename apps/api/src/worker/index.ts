import { env } from 'cloudflare:workers';
import { BACKGROUND, coreFor } from './route';

export { Core } from './core';

/**
 * Core on Cloudflare Workers. Each request goes to one of core's Durable Objects (`coreFor`), and
 * each of those is a server as `src/main.ts` starts one in Node. It has no address of its own:
 * web's Worker is bound to it (apps/web/wrangler.jsonc).
 */
export default {
  fetch: async (request: Request) =>
    env.CORE.getByName(await coreFor(request, env.CORE_JWT_SECRET)).fetch(request),
  /** Starts the background core after a deploy or a crash; its alarm keeps it running. */
  scheduled: () => env.CORE.getByName(BACKGROUND).wake(),
};
