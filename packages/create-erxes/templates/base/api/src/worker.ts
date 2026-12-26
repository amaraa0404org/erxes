import { httpServerHandler } from 'cloudflare:node';
import { env } from 'cloudflare:workers';
import { perRequest } from '#/db/pool.ts';

const PORT = 3399;

/**
 * Loads the API on the first request, not at startup: config.ts reads the environment as it loads,
 * and a Worker may not start timers or make random values before a request.
 */
const load = async () => {
  process.env['DATA_URL'] = env.HYPERDRIVE.connectionString;

  const { createApp } = await import('#/server.ts');

  createApp().listen(PORT);

  return httpServerHandler({ port: PORT });
};

let api: ReturnType<typeof load> | undefined;

const answer = async (request: Request, bindings: unknown, context: ExecutionContext) => {
  // A start that failed is logged and tried again by the next request.
  api ??= load().catch((error: unknown) => {
    api = undefined;
    // The logger reads the settings, which may be what failed.
    process.stderr.write(
      `The API did not start: ${error instanceof Error ? error.stack : String(error)}\n`,
    );

    throw error;
  });

  const { fetch } = await api;

  return perRequest(() => fetch(request, bindings, context));
};

/** The API on Cloudflare Workers. `pnpm worker:deploy` applies migrations and registers with core. */
export default {
  fetch: (request: Request, bindings: unknown, context: ExecutionContext) => {
    const response = answer(request, bindings, context);

    // Runs to the end even when the caller hangs up: other requests may be waiting for the core
    // token or signing keys this one is fetching.
    context.waitUntil(response);

    return response;
  },
};
