import { env, WorkerEntrypoint } from 'cloudflare:workers';
import type { DiscordTarget } from '~/modules/integrations/discordSessions';
import type { JobsService, RunningJob } from '~/modules/jobs/queues';
import type { Guest } from '~/modules/live/guests';
import type { AppEvent } from '@erxes/plugin-sdk/integrations';
import { announceDeploy } from './cores';
import type { DiscordCore } from './discord/bindings';
import { loaded } from './failedStart';
import { httpWorker } from './httpWorker';
import type { GuestChecks } from './live/rooms';

export { Agent } from './agents/agent';

export { Core } from './core';

/** How long after a deploy cron sees to its license; the daily job does after that. */
const LICENSE_MS = 60 * 60_000;

const http = httpWorker(async () => (await import('./server')).app);

const jobs = () => loaded(() => import('./jobWorker'));

const discord = () => loaded(() => import('./discordBridge'));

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

/**
 * Says which Discord bots something listens on, and takes what they hear, for `erxes-discord`
 * (`./discord`): only a Worker bound to this entrypoint reaches it.
 */
export class DiscordBridge extends WorkerEntrypoint implements DiscordCore {
  async loadTargets() {
    return (await discord()).loadTargets();
  }

  async publish(targets: DiscordTarget[], event: AppEvent) {
    await (await discord()).publish(targets, event);
  }
}

/** `/core/health`: whether this version answers requests, its database too. */
const health = async () => {
  const running = await http.isRunning();

  return Response.json(
    { running, version: env.VERSION.id },
    { status: running ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  );
};

/** Loads core only for a new deploy that has a key. */
const fetchFirstLicense = async () => {
  if (env.ERXES_ACTIVATION_KEY && Date.now() - Date.parse(env.VERSION.timestamp) < LICENSE_MS)
    await (await loaded(() => import('./firstLicense'))).fetchFirstLicense();
};

/**
 * Core on Cloudflare Workers: the app `src/main.ts` serves in Node, answered by the Worker itself.
 * Its jobs run in `JobWorker`, each conversation of an agent in an object of its own (`Agent`), and
 * browsers listen in `erxes-live` (`./liveStreams.ts`). It has no address of its own: web's Worker
 * is bound to it (apps/web/wrangler.jsonc).
 */
export default {
  fetch: async (request: Request, bindings: unknown, context: unknown) =>
    new URL(request.url).pathname === '/core/health'
      ? health()
      : http.fetch(request, bindings, context),
  /** Sees to what a deploy brings: one that fails doesn't keep the other from it. */
  scheduled: async () => {
    const seen = await Promise.allSettled([announceDeploy(), fetchFirstLicense()]);
    const failed = seen.find((one) => one.status === 'rejected');

    if (failed) throw failed.reason;
  },
};
