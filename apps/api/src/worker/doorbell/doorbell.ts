import { setTimeout as sleep } from 'node:timers/promises';
import { DurableObject, type DurableObjectState } from 'cloudflare:workers';
import { withoutValues } from '@erxes/plugin-sdk/logger';
import type { PgBoss } from 'pg-boss';
import { TICK_MS, tickWatch } from '../tick';
import type { DoorbellEnv } from './bindings';
import { callsOf } from './calls';
import { dispatcher } from './dispatch';
import { log } from './log';
import { listenLive, queueOf, refuseBypassingRole } from './postgres';
import { queueWorkers } from './workers';

/** How soon it tries again after it could not work. */
const RETRY_MS = 5000;

/** How long `health` waits for Postgres. */
const ANSWER_MS = 5000;

type Live = Awaited<ReturnType<typeof listenLive>>;

interface Started {
  boss: PgBoss;
  live: Live;
  workers: ReturnType<typeof queueWorkers>;
}

/**
 * The one object that stays connected to Postgres on Workers: it hears when a job is added, claims
 * it and has core's Worker run it (`JobWorker`), and hears what `core_live` announces. It runs no
 * job and holds no code of core's, so it is small and a job that breaks its Worker leaves it be.
 *
 * An alarm keeps it running, and cron starts it after a crash or a deploy.
 */
export class Doorbell extends DurableObject {
  private started: Started | null = null;
  /** The look at Postgres and core's Worker that is under way. */
  private looking: Promise<void> | null = null;
  /** Whether another copy runs instead, as far as this one knows (`end`). */
  private ended = false;
  /** Live updates heard since it started. */
  private heard = 0;
  /** Notices that it ticks no more. */
  private readonly nextTick = tickWatch();
  private readonly calls = callsOf(() => this.tickIn(0));

  constructor(
    ctx: DurableObjectState,
    private readonly bound: DoorbellEnv,
  ) {
    super(ctx, bound);
  }

  /** Asks for a tick from background work, which waits for nothing. An ended copy asks for none. */
  private tickIn(ms: number) {
    if (this.ended) return;

    this.ctx.storage.setAlarm(Date.now() + ms).catch((error: unknown) => {
      log.error({ err: error }, 'the doorbell could not set its alarm');
    });
  }

  private async start(): Promise<Started> {
    const boss = queueOf(this.bound);
    let live: Live | null = null;

    try {
      await boss.start();
      await refuseBypassingRole(boss);

      live = await listenLive(boss, {
        // `core_live` has no listener outside `Core` yet: the count shows that it is heard.
        signal: () => {
          this.heard += 1;
        },
        listening: () => log.info({}, 'listens for live updates'),
      });

      if (this.ended) throw new Error('another copy took its place while it started');

      const run = dispatcher({ bound: this.bound, boss, calls: this.calls });

      return { boss, live, workers: queueWorkers(boss, this.bound.JOBS, run) };
    } catch (error) {
      await live?.close().catch(() => undefined);
      await boss.stop({ graceful: false }).catch(() => undefined);

      throw error;
    }
  }

  private async look() {
    try {
      this.started ??= await this.start();
      await this.started.workers.follow();
    } catch (error) {
      if (this.ended) {
        log.info({ err: error }, 'a replaced doorbell stopped starting');

        return;
      }

      log.error({ err: error }, 'the doorbell can claim no jobs now');
      await this.started?.workers.pause();
      this.tickIn(RETRY_MS);
    }
  }

  /**
   * Starts what isn't running and follows core to its newest version (`looking`). The tick itself
   * is over once the next one is set, which may come as soon as `calls` needs it.
   */
  private async tick() {
    this.ended = false;
    this.nextTick.waitFor(() => void this.end());

    const next = Date.now() + (this.calls.renew() ? 0 : TICK_MS);
    const set = this.ctx.storage.setAlarm(next);

    this.looking ??= this.look().finally(() => {
      this.looking = null;
    });
    await set;
  }

  /** Cloudflare runs another copy, which gets the alarms: this one claims no more, and ends. */
  private async end() {
    const { started } = this;

    this.ended = true;
    this.started = null;
    // Calls that wait would hold up the queue's end until their jobs' time is over.
    this.calls.stop();

    if (!started) return;

    try {
      await started.live.close();
      await started.boss.stop({ timeout: started.workers.longest() * 1000 });
    } catch (error) {
      log.error({ err: error }, 'a replaced doorbell could not end');
    }
  }

  async alarm() {
    await this.tick();
  }

  /** Cron starts it, or keeps it running. */
  async wake() {
    await this.tick();
  }

  /** Whether it claims jobs and Postgres answers it. It starts for the question. */
  async health() {
    const waits = new AbortController();

    try {
      if (!this.started?.workers.version()) {
        await this.tick();
        await this.looking;
      }

      const { started, heard } = this;
      const version = started?.workers.version() ?? null;

      const answer = await Promise.race([
        started?.boss.getDb().executeSql('select 1'),
        sleep(ANSWER_MS, null, { signal: waits.signal }),
      ]);

      return { running: Boolean(version && answer), jobs: version, heard };
    } catch (error) {
      // Cloudflare stores what a call throws.
      throw withoutValues(error);
    } finally {
      waits.abort();
    }
  }
}
