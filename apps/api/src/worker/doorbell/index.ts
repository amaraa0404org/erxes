import type { DoorbellEnv } from './bindings';

export { Doorbell } from './doorbell';

/** The one doorbell, near Postgres: Cloudflare starts an object near its first caller otherwise. */
const doorbell = ({ DOORBELL, CORE_LOCATION }: DoorbellEnv) =>
  DOORBELL.getByName('doorbell', CORE_LOCATION ? { locationHint: CORE_LOCATION } : {});

/** How long an answer of `/health` counts, so that asking it often is no load on the doorbell. */
const HEALTH_MS = 5000;

const last = { running: false, body: '', until: 0 };

/** `/health`: whether jobs are claimed and Postgres answers. */
const health = async (bound: DoorbellEnv) => {
  if (last.until < Date.now()) {
    const told = await doorbell(bound)
      .health()
      .catch(() => ({ running: false, jobs: null, heard: 0, rooms: 0 }));

    last.running = told.running;
    last.body = JSON.stringify({ ...told, version: bound.VERSION.id });
    last.until = Date.now() + HEALTH_MS;
  }

  return new Response(last.body, {
    status: last.running ? 200 : 503,
    headers: { 'Cache-Control': 'no-store', 'Content-Type': 'application/json' },
  });
};

/** The doorbell's Worker: cron, its health, and nothing else. */
export default {
  fetch: async (request: Request, bound: DoorbellEnv) =>
    new URL(request.url).pathname === '/health'
      ? health(bound)
      : new Response(null, { status: 404 }),
  scheduled: (_event: unknown, bound: DoorbellEnv) => doorbell(bound).wake(),
};
