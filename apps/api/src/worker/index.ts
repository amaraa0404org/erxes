import { env, WorkerEntrypoint } from 'cloudflare:workers';
import type { JobsService, RunningJob } from '~/modules/jobs/queues';
import type { Guest } from '~/modules/live/guests';
import { backgroundCore, backgroundName, objectNamed } from './cores';
import { loaded } from './failedStart';
import { httpWorker } from './httpWorker';
import type { GuestChecks } from './live/rooms';

export { Core } from './core';

const http = httpWorker(async () => (await import('./server')).app);

const jobs = () => loaded(() => import('./jobWorker'));

/**
 * Runs core's jobs for the doorbell, which claims them (`./doorbell`): only a Worker bound to this
 * entrypoint reaches it. Each job is a call of its own, in whichever copy of this Worker is free.
 */
export class JobWorker extends WorkerEntrypoint implements JobsService {
  /** Loads nothing: the doorbell asks every half minute. */
  async version() {
    return env.VERSION.id;
  }

  async queues() {
    return (await jobs()).queues();
  }

  async runJob(name: string, job: RunningJob) {
    return (await jobs()).runJob(name, job);
  }
}

/**
 * Says whether those who listen to live updates still may, for the rooms they are in (`./live`):
 * only a Worker bound to this entrypoint reaches it.
 */
export class LiveAuth extends WorkerEntrypoint implements GuestChecks {
  async recheck(guests: Guest[]) {
    return (await loaded(() => import('./liveAuth'))).recheckGuests(guests);
  }
}

/** The answer that stays open and tells what an agent in the background core does. */
const isWatch = (path: string) => /^\/core\/v1\/assistant\/threads\/[^/]+\/watch$/.test(path);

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
 * Its jobs run in `JobWorker`, browsers listen in `erxes-live` (`./liveStreams.ts`), and what else
 * outlives a request runs in the background core (`Core`). It has no address of its own: web's Worker is bound to it (apps/web/wrangler.jsonc).
 */
export default {
  fetch: async (request: Request, bindings: unknown, context: unknown) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/core/health') return health();

    if (isWatch(pathname)) return (await backgroundCore()).fetch(request);

    return http.fetch(request, bindings, context);
  },
  /** Starts the background core after a crash or a deploy; its alarm keeps it running. */
  scheduled: () => objectNamed(backgroundName()).wake(),
};
