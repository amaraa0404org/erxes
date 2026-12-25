import { env } from 'cloudflare:workers';
import { coreNamed } from './cores';
import { BACKGROUND, coreFor } from './route';

export { Core } from './core';

const SECRETS = { jwtSecret: env.CORE_JWT_SECRET, signingKey: env.CORE_SIGNING_KEY };

/**
 * Core on Cloudflare Workers. Each request goes to one of core's Durable Objects (`coreFor`), and
 * each of those is a server as `src/main.ts` starts one in Node. It has no address of its own:
 * web's Worker is bound to it (apps/web/wrangler.jsonc).
 */
export default {
  fetch: async (request: Request) => coreNamed(await coreFor(request, SECRETS)).fetch(request),
  /** Starts the background core after a crash, or anew after a deploy; its alarm keeps it running. */
  scheduled: () => coreNamed(BACKGROUND).wake(env.VERSION.timestamp),
};
