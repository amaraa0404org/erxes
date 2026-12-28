import type { CoreEnv } from './bindings';

/** How long an answer of `/health` counts, so that asking it often is no load on what it asks. */
const HEALTH_MS = 5000;

interface Kept<Health> {
  health: () => Promise<Health>;
  /** Starts it, or keeps it running. */
  wake: () => Promise<void>;
}

/**
 * A Worker beside core that keeps one object running: cron wakes it, `/health` answers what it says
 * of itself and its version, and there is nothing else. `unreachable` is for one that says nothing.
 */
export const sideWorker = <
  Env extends Pick<CoreEnv, 'VERSION'>,
  Health extends { running: boolean },
>(
  kept: (bound: Env) => Kept<Health>,
  unreachable: NoInfer<Health>,
) => {
  const last = { running: false, body: '', until: 0 };

  return {
    fetch: async (request: Request, bound: Env) => {
      if (new URL(request.url).pathname !== '/health') return new Response(null, { status: 404 });

      if (last.until < Date.now()) {
        const told = await kept(bound)
          .health()
          .catch(() => unreachable);

        last.running = told.running;
        last.body = JSON.stringify({ ...told, version: bound.VERSION.id });
        last.until = Date.now() + HEALTH_MS;
      }

      return new Response(last.body, {
        status: last.running ? 200 : 503,
        headers: { 'Cache-Control': 'no-store', 'Content-Type': 'application/json' },
      });
    },
    scheduled: (_event: unknown, bound: Env) => kept(bound).wake(),
  };
};
