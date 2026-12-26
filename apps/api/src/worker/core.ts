import { DurableObject, env } from 'cloudflare:workers';
import { withoutValues } from '@erxes/plugin-sdk/logger';
import { type Host, runInHost } from '@erxes/core-db/host';
import type { Conversation } from '~/modules/agents/recovery';
import type { RunningJob } from '~/modules/jobs/jobs';
import { askServer } from './askServer';
import type { Relay } from './liveRelay';
import { BACKGROUND } from './route';
import type { Server } from './server';

/** How often a core with work goes on: Cloudflare stops one nothing has called for a while. */
const TICK_MS = 30_000;

/** How long agents at work put off a deploy: Cloudflare itself restarts a core after 5 minutes. */
const FINISH_MS = 4 * 60_000;

interface Started {
  server: Server;
  /** The background core's. */
  relay: Relay | null;
}

/**
 * One running core: an organisation's, a public one or the background one (`coreFor`). To the rest
 * of core it is one server among several, as when Node runs more than one.
 */
export class Core extends DurableObject {
  private readonly host: Host = { name: this.ctx.id.name ?? BACKGROUND };
  private started: Promise<Started> | null = null;
  /** The relay that sends this core live updates, while it asks for them. */
  private relay: string | null = null;
  /** The calls waiting for the next alarm to follow live updates. */
  private asked: PromiseWithResolvers<void> | null = null;
  /** The background core's deploy, which cron keeps the latest. */
  private latest = env.VERSION.timestamp;

  private async load(): Promise<Started> {
    // Core's modules take longer to load than a Worker may take to start.
    const { server } = await import('./server');

    if (this.host.name === BACKGROUND) {
      const { relay, working } = server.startBackground();

      // Half started is no use: the next alarm starts it anew.
      working.catch((error: unknown) => {
        server.log.error({ err: error }, 'the background core could not start');
        this.ctx.abort();
      });

      return { server, relay };
    }

    await server.startServing();

    return { server, relay: null };
  }

  private start() {
    this.started ??= this.load().catch((error: unknown) => {
      // The next call tries again.
      this.started = null;

      throw error;
    });

    return this.started;
  }

  /** Runs `fn` in this core, started first. */
  private run<T>(fn: (started: Started) => T | Promise<T>) {
    return runInHost(this.host, async () => {
      try {
        return await fn(await this.start());
      } catch (error) {
        // Cloudflare stores what a call throws.
        throw withoutValues(error);
      }
    });
  }

  /** Runs `fn` in a core that follows live updates, and ticks while it has work. */
  private serve<T>(fn: (server: Server) => T | Promise<T>) {
    return this.run(async ({ server, relay }) => {
      if (!relay && !this.relay) await this.askToListen();

      return fn(server);
    });
  }

  /**
   * Stops, and starts at once on the code of the `latest` deploy. Cloudflare leaves a
   * core that is never idle on the code it started with. Agents get a while to finish; those that
   * don't go on from their last step in the new core.
   */
  private async renew(latest: string) {
    const deployed = Date.parse(latest);

    if (deployed <= Date.parse(env.VERSION.timestamp)) return;

    if (this.started) {
      const working = await this.run(({ server }) => server.agentsWork());

      if (working && Date.now() < deployed + FINISH_MS) return;

      await this.run(({ server }) => server.closeAgents());
    }

    await this.ctx.storage.setAlarm(Date.now());
    // Stopping drops what isn't stored yet.
    await this.ctx.storage.sync();
    this.ctx.abort('a newer deploy');
  }

  /**
   * Follows live updates from the alarm. Cloudflare allows 16 calls in a chain and counts a core's
   * calls from the newest one it got: following from inside a job would put the background core's
   * next jobs deeper each time. An alarm starts a new chain.
   */
  private async askToListen() {
    this.asked ??= Promise.withResolvers();

    const { promise } = this.asked;

    await this.ctx.storage.setAlarm(Date.now());

    return promise;
  }

  /** Only the alarm calls it. */
  private async listen(server: Server) {
    try {
      const followed = await server.followRelay(this.host.name, this.relay);

      this.relay = followed?.relay ?? null;
      this.latest = followed?.version ?? this.latest;
      await this.ctx.storage.setAlarm(Date.now() + TICK_MS);
      this.asked?.resolve();
    } catch (error) {
      this.asked?.reject(error);

      throw error;
    } finally {
      this.asked = null;
    }
  }

  override fetch(request: Request) {
    return this.serve((server) => askServer(server.PORT, request));
  }

  /** The tick: Cloudflare calls it at the time `setAlarm` was given. */
  async alarm() {
    if (this.host.name === BACKGROUND) {
      await this.wake();

      return;
    }

    // Stopped since, with nothing to go on with: the next call starts it.
    if (!this.started) return;

    await this.renew(this.latest);

    await this.run(async ({ server }) => {
      if (this.asked || server.isBusy()) await this.listen(server);
      else this.relay = null;
    });
  }

  /** Starts the background core, or keeps it running; `latest` is the deploy cron runs. */
  async wake(latest = env.VERSION.timestamp) {
    await this.ctx.storage.setAlarm(Date.now() + TICK_MS);
    await this.renew(latest);
    await this.run(() => undefined);
  }

  /** Sends the core `name` live updates for a while: only the background core can. */
  follow(name: string) {
    return this.run(({ relay }) => {
      if (!relay) throw new Error(`${this.host.name} is not the background core`);

      return relay.follow(name);
    });
  }

  /** Runs a job the background core fetched. */
  runJob(name: string, job: RunningJob) {
    return this.serve((server) => server.runJobHere(name, job));
  }

  /** Goes on with a conversation a crash or a deploy cut off. */
  resumeAgent(conversation: Conversation) {
    return this.serve((server) => server.resumeAgent(conversation));
  }

  /** Takes one live update from the background core. */
  liveSignal(payload: string) {
    return this.run(({ server }) => server.liveHub().receive(payload));
  }

  liveState(connected: boolean) {
    return this.run(({ server }) => server.liveHub().setConnected(connected));
  }

  liveMissed() {
    return this.run(({ server }) => server.liveHub().missed());
  }
}
