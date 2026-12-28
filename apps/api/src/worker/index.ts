import { env } from 'cloudflare:workers';
import { backgroundCore, backgroundName, objectNamed } from './cores';
import { httpWorker } from './httpWorker';

export { Core } from './core';

const http = httpWorker(async () => (await import('./server')).app);

/**
 * The answers that stay open and tell what the background core hears or runs. It feeds them until
 * core has a Worker for live updates (apps/api/AGENTS.md). By their exact paths: an app
 * that asks for `text/event-stream`, as MCP clients do, is answered here like any other.
 */
const isStream = (path: string) =>
  path === '/core/v1/stream' ||
  path === '/core/v1/personal/stream' ||
  /^\/core\/v1\/assistant\/threads\/[^/]+\/watch$/.test(path);

/** `/core/health`: whether this version answers requests, its database too. */
const health = async () => {
  const running = await http.isRunning();

  return Response.json(
    { running, version: env.VERSION.id },
    { status: running ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  );
};

/**
 * Core on Cloudflare Workers: the app `src/main.ts` serves in Node, answered by the Worker itself.
 * What outlives a request runs in the background core (`Core`). It has no address of its own: web's
 * Worker is bound to it (apps/web/wrangler.jsonc).
 */
export default {
  fetch: async (request: Request, bindings: unknown, context: unknown) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/core/health') return health();

    if (isStream(pathname)) return (await backgroundCore()).fetch(request);

    return http.fetch(request, bindings, context);
  },
  /** Starts the background core after a crash or a deploy; its alarm keeps it running. */
  scheduled: () => objectNamed(backgroundName()).wake(),
};
