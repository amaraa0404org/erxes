import { handleAsNodeRequest } from 'cloudflare:node';
import { DurableObject, env } from 'cloudflare:workers';
import { withoutValues } from '@erxes/plugin-sdk/logger';
import type { HandMessage, submitMessage } from '~/modules/agents/agentRun';
import type { BackgroundWork } from './backgroundWork';
import { BACKGROUND, deploysCore, readName } from './cores';
import { announce, readDeploys, type Word } from './deploys';
import { logFailedStart } from './failedStart';
import type { Server } from './server';
import { TICK_MS, tickWatch } from './tick';
import { withWholeAgent } from './wholeAgent';

/** How long after it was called a core on another deploy's code stops: its caller has its answer. */
const STOP_MS = 1000;

interface Started {
  server: Server;
  work: BackgroundWork;
}

/** What a call hears from a core that Cloudflare started on the code of another deploy. */
const OTHER_CODE = 'the background core starts anew on the code of its deploy';

/**
 * The background core: what outlives a request. It keeps Discord's connection and runs the agents,
 * which plain requests and jobs hand messages (`submitMessage`). It listens for the notices that
 * stop or move them, and tells browsers what one does (`isWatch`, `index.ts`). Every other request
 * is answered by the Worker itself, jobs run in `JobWorker`, and browsers' live updates come from
 * `erxes-live`.
 *
 * Every deploy has its own (`backgroundCore`): the one before ends once the new one has taken over
 * and what it began is done. One more object, `deploys`, only remembers
 * which deploy runs.
 */
export class Core extends DurableObject {
  private readonly name = readName(this.ctx.id.name);
  private readonly deploy = env.VERSION.timestamp;
  /**
   * Cloudflare may start a core on the code of the deploy before or after its own. Then it loads
   * nothing, as the process may hold what the core of that code has open, and stops at once, to
   * start on its own.
   */
  private readonly hasOwnCode = this.name.role === BACKGROUND && this.name.deploy === this.deploy;
  private started: Promise<Started> | null = null;
  /** Notices that it ticks no more. */
  private readonly nextTick = tickWatch();

  protected async load(): Promise<Started> {
    try {
      // Core's modules take longer to load than a Worker may take to start.
      const { server } = await import('./server');

      return { server, work: await server.startBackground() };
    } catch (error) {
      // The next call tries again.
      this.started = null;
      await logFailedStart(error);

      throw error;
    }
  }

  private stopSoon() {
    setTimeout(() => this.ctx.abort(OTHER_CODE), STOP_MS);
  }

  /** Runs `fn` in this core, started first. */
  private async run<T>(fn: (started: Started) => T | Promise<T>) {
    if (!this.hasOwnCode) {
      this.stopSoon();

      throw new Error(OTHER_CODE);
    }

    try {
      this.started ??= this.load();

      return await fn(await this.started);
    } catch (error) {
      // Cloudflare stores what a call throws.
      throw withoutValues(error);
    }
  }

  /**
   * Runs `fn` for a call from outside, and ticks at once. Cloudflare allows 16 calls in a chain and
   * counts this core's own from the newest one it got: an agent whose tool calls back here would
   * put its next calls deeper each time. An alarm starts a new chain.
   */
  private answer<T>(fn: (server: Server) => T | Promise<T>) {
    return this.run(async ({ server }) => {
      await this.ctx.storage.setAlarm(Date.now());

      return fn(server);
    });
  }

  /** Tells a browser what an agent does (`isWatch`): the only requests that come here. */
  override async fetch(request: Request) {
    if (!this.hasOwnCode) {
      this.stopSoon();

      return new Response(null, { status: 503, headers: { 'Retry-After': '3' } });
    }

    return this.answer(({ PORT }) => handleAsNodeRequest(PORT, withWholeAgent(request)));
  }

  /** The tick: Cloudflare calls it at the time `setAlarm` was given. */
  async alarm() {
    if (this.hasOwnCode) await this.work(false);
  }

  /** Cron starts the background core, or keeps it running. */
  async wake() {
    if (this.hasOwnCode) await this.work(true);
    else this.stopSoon();
  }

  /** Ends what the background core does. Its next tick, if one comes, starts all of it anew. */
  private async end({ server, work }: Started) {
    this.started = null;
    work.stop();
    await server.stopBackground();
  }

  /** A replaced copy hears nothing of a new deploy: without a tick it ends its work by itself. */
  private async endIfReplaced() {
    const started = await this.started?.catch(() => null);

    if (!started) return;

    this.nextTick.waitFor(() => {
      this.end(started).catch((error: unknown) => {
        started.server.log.error({ err: error }, 'a replaced background core could not end');
      });
    });
  }

  /**
   * The background core's tick. It works while its deploy runs. After that it takes no new work, waits
   * for the agents that work in it, and then stops.
   */
  private async work(byCron: boolean) {
    // However long the work takes to start: it counts from the end of the tick.
    this.nextTick.stop();
    await this.ctx.storage.setAlarm(Date.now() + TICK_MS);

    try {
      if (await this.workOn(byCron)) await this.ctx.storage.deleteAlarm();
    } finally {
      await this.endIfReplaced();
    }
  }

  /** Answers whether all of it is over. */
  private workOn(byCron: boolean) {
    return this.run(async (started) => {
      const { server, work } = started;

      const say = () =>
        deploysCore().announce({ deploy: this.deploy, byCron, works: work.works() });

      let turn = await say();

      // Whoever starts the work asks again once it has: until then cron's word stands.
      if (turn === 'replaced' && work.isStarting()) return false;

      if (turn !== 'replaced' && !work.works() && (await work.start())) turn = await say();

      if (turn !== 'replaced') return false;

      work.stop();
      // Each time: an agent may have opened here since.
      server.moveAway();

      if (server.isBusy() || !work.isOver()) return false;

      await this.end(started);

      return true;
    });
  }

  /** Notes which deploy runs (`announce`): only the one named `deploys` is asked. */
  announce(word: Word) {
    return announce(this.ctx.storage, word);
  }

  /** Which deploys there are: only the one named `deploys` is asked. */
  deploys() {
    return readDeploys(this.ctx.storage);
  }

  /** Has it start, or start anew on the code of its deploy, and answers at once. */
  async prepare() {
    if (this.hasOwnCode) await this.ctx.storage.setAlarm(Date.now());
    else this.stopSoon();
  }

  /** Whether it has started, without starting it. */
  isUp() {
    return Promise.resolve(this.started !== null);
  }

  /** Takes a message for an agent from one of the Worker's requests. */
  async submitMessage(...args: Parameters<typeof submitMessage>): ReturnType<typeof submitMessage> {
    if (!this.hasOwnCode) {
      this.stopSoon();

      return { busy: OTHER_CODE };
    }

    return this.answer((server) => server.submitMessage(...args));
  }

  /** Resumes the agents a crash cut off, whose conversations are free since (`agents.recover`). */
  recoverAgents() {
    return this.answer((server) => server.recoverAgents());
  }

  /** Takes a message for a conversation an agent works in here (`takeMessage`). */
  async takeMessage(...args: Parameters<HandMessage>): ReturnType<HandMessage> {
    return this.started ? this.answer((server) => server.takeMessage(...args)) : null;
  }
}
