import { DurableObject, env, waitUntil } from 'cloudflare:workers';
import { withoutValues } from '@erxes/plugin-sdk/logger';
import { runInHost } from '@erxes/core-db/host';
import type { HandMessage } from '~/modules/agents/agentRun';
import type { Conversation } from '~/modules/agents/recovery';
import type { RunningJob } from '~/modules/jobs/jobs';
import { askServer } from './askServer';
import type { BackgroundWork } from './backgroundWork';
import {
  askDeploys,
  coreNamed,
  deployBefore,
  deploysCore,
  hostOf,
  isSettled,
  objectNamed,
  type Place,
  readName,
} from './cores';
import { announce, readDeploys, type Word } from './deploys';
import { logFailedStart } from './failedStart';
import type { Relay } from './liveRelay';
import { findPlace } from './places';
import { BACKGROUND } from './route';
import type { Server } from './server';

/** How often a core with work goes on: Cloudflare stops one nothing has called for a while. */
const TICK_MS = 30_000;

/** How long after its last tick a core that still has work counts as replaced: one may be missed. */
const REPLACED_MS = 2.5 * TICK_MS;

/** How long nothing may call a core before it stops. */
const QUIET_MS = 1000;

/** How long an announced call (`expectCall`) may take to arrive. */
const EXPECT_MS = 5000;

interface Started {
  server: Server;
  /** The background core's. */
  background: { relay: Relay; work: BackgroundWork } | null;
}

/**
 * One running core: an organisation's, a public one or the background one (`coreFor`). To the rest
 * of core it is one server among several, as when Node runs more than one. Every deploy has its
 * own (`servingCore`): the ones before take no new calls, and end once what they began is done.
 */
export class Core extends DurableObject {
  private readonly name = readName(this.ctx.id.name);
  /** The deploy whose code it runs: for a while after a deploy, not always the one it is of. */
  private readonly deploy = env.VERSION.timestamp;
  private readonly hasOwnCode = this.name.deploy === this.deploy;
  private host = this.newHost();
  private started: Promise<Started> | null = null;
  /** Whether its deploy ran, now or before; null until somebody says so. */
  private hasRun: boolean | null = null;
  /** Whether it has started, hears live updates and its deploy ran. */
  private isReady = false;
  /** The relay that sends this core live updates, while it asks for them. */
  private relay: string | null = null;
  /** The calls waiting for the next alarm to follow live updates. */
  private asked: PromiseWithResolvers<void> | null = null;
  /** Ends the streams of a core that ticks no more (`awaitTick`). */
  private noTick: NodeJS.Timeout | undefined;
  /** How many calls it answers now. */
  private calls = 0;
  private stopping: NodeJS.Timeout | undefined;
  /** When a call was last announced. */
  private expected = 0;
  /** The name of the object that has this one's role. */
  private placed: Promise<Place> | null = null;

  private newHost() {
    return hostOf(this.ctx.id.name ?? '', this.deploy);
  }

  protected async load(): Promise<Started> {
    // Core's modules take longer to load than a Worker may take to start.
    const { server } = await import('./server');

    if (this.name.role === BACKGROUND)
      return { server, background: server.startBackground(() => this.newHost()) };

    await server.startServing();

    return { server, background: null };
  }

  private async tryStart() {
    try {
      return await this.load();
    } catch (error) {
      // The next call tries again.
      this.started = null;
      await logFailedStart(error);

      throw error;
    }
  }

  private start() {
    this.started ??= this.tryStart();

    return this.started;
  }

  private beginCall() {
    clearTimeout(this.stopping);
    this.stopping = undefined;
    this.calls += 1;
  }

  private endCall() {
    this.calls -= 1;

    if (this.shouldStop()) this.stopOnceQuiet();
  }

  /**
   * On another deploy's code long after its own deploy, as right after a rollback. Before that the
   * callers know better: they have it stop (`startAnew`) once they call another one.
   */
  private shouldStop() {
    return !this.hasOwnCode && this.name.deploy !== null && isSettled(this.name.deploy);
  }

  /** Runs `fn` in this core, started first. */
  private run<T>(fn: (started: Started) => T | Promise<T>) {
    this.beginCall();

    return runInHost(this.host, async () => {
      try {
        return await fn(await this.start());
      } catch (error) {
        // Cloudflare stores what a call throws.
        throw withoutValues(error);
      } finally {
        this.endCall();
      }
    });
  }

  /**
   * Stops this core once nothing has called it for a moment and no agent works in it: Cloudflare
   * starts it anew on the code it has by then.
   */
  private stopOnceQuiet() {
    this.stopping ??= setTimeout(() => void this.stopIfQuiet(), QUIET_MS);
  }

  private async stopIfQuiet() {
    this.stopping = undefined;

    const started = await this.started?.catch(() => null);
    const isWorking = started && runInHost(this.host, () => started.server.hasAgents());

    if (isWorking || Date.now() - this.expected < EXPECT_MS) this.stopOnceQuiet();
    else if (this.calls === 0) this.ctx.abort('it starts anew on the code of its deploy');
  }

  /** Runs `fn` in a core that follows live updates, and ticks while it has work. */
  private serve<T>(fn: (server: Server) => T | Promise<T>) {
    return this.run(async ({ server, background }) => {
      if (!background && !this.relay) await this.askToListen();

      return fn(server);
    });
  }

  private async askWhetherRun() {
    if (this.hasRun) return true;

    const deploys = await askDeploys();

    if (deploys)
      this.hasRun =
        deploys.newest !== null && Date.parse(this.deploy) <= Date.parse(deploys.newest);

    return this.hasRun;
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

  /**
   * Cloudflare may start another copy of a core, after a deploy or on another machine, and leave
   * this one running while it has something open. Alarms, calls and live updates reach only the
   * new one: without its next tick this one ends its streams, which browsers open there, or, as
   * the background core, its work.
   */
  private awaitTick(end: () => void) {
    clearTimeout(this.noTick);
    this.noTick = setTimeout(end, REPLACED_MS);
  }

  /** Only the alarm calls it. */
  private async listen(server: Server) {
    this.awaitTick(() => runInHost(this.host, () => server.liveHub().setReplaced(true)));

    try {
      this.relay = await server.followRelay(this.name.role, this.relay);
      await this.ctx.storage.setAlarm(Date.now() + TICK_MS);
      this.asked?.resolve();
    } catch (error) {
      this.asked?.reject(error);

      throw error;
    } finally {
      this.asked = null;
    }
  }

  /**
   * The object that has this one's role: itself, or a spare nearer to Postgres. The first call has
   * it looked for, also when that one stops waiting.
   */
  place() {
    return this.ownPlace();
  }

  private async ownPlace(): Promise<Place> {
    if (this.name.isSpare) return { name: this.ctx.id.name ?? '', isNoted: true };

    this.beginCall();
    this.placed ??= findPlace(this.ctx.storage, this.name.deploy, this.ctx.id.name ?? '').catch(
      (error: unknown) => {
        this.placed = null;

        throw error;
      },
    );
    waitUntil(this.placed);

    try {
      return await this.placed;
    } finally {
      this.endCall();
    }
  }

  /** How many milliseconds a question to Postgres takes from here. */
  async distance() {
    const { distance } = await import('./distance');

    return distance();
  }

  /** Answers a request, which counts as a call until its answer is sent whole. */
  override async fetch(request: Request) {
    this.beginCall();

    const sending = await this.answer(request).catch((error: unknown) => {
      this.endCall();

      throw error;
    });

    if (!this.shouldStop() || !sending.body) {
      this.endCall();

      return sending;
    }

    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();

    // Fails when the caller goes away: that ends the call too.
    sending.body
      .pipeTo(writable)
      .catch(() => null)
      .finally(() => this.endCall());

    return new Response(readable, sending);
  }

  /**
   * Answers a request. The core of the deploy before answers it, while that still runs its own
   * code, when this one can't start or its deploy never took over: nothing has begun here.
   */
  private async answer(request: Request): Promise<Response> {
    const place = await this.ownPlace();

    if (place.name !== this.ctx.id.name) return objectNamed(place.name).fetch(request);

    const failure: { error?: unknown } = {};

    const server = await this.serve((started) => started).catch((error: unknown) => {
      failure.error = error;

      return null;
    });

    const isPassedOver =
      isSettled(this.deploy) && this.hasOwnCode && (await this.askWhetherRun()) === false;

    if (server && !isPassedOver) return this.run(() => askServer(server.PORT, request));

    const before = this.hasOwnCode ? await deployBefore(this.deploy) : null;

    if (before) return (await coreNamed(this.name.role, before)).fetch(request);

    if (server) return this.run(() => askServer(server.PORT, request));

    throw failure.error;
  }

  /** The tick: Cloudflare calls it at the time `setAlarm` was given. */
  async alarm() {
    if (this.name.role === BACKGROUND) {
      if (this.hasOwnCode) await this.work(false);

      return;
    }

    // Stopped since, with nothing to go on with: the next call starts it.
    if (!this.started) return;

    await this.run(async ({ server }) => {
      if (this.asked || server.isBusy()) await this.listen(server);
      else {
        this.relay = null;
        clearTimeout(this.noTick);
      }
    });
  }

  /** Cron starts the background core, or keeps it running. */
  async wake() {
    if (this.hasOwnCode) await this.work(true);
    else this.stopOnceQuiet();
  }

  /** Ends what the background core does. Its next tick, if one comes, starts all of it anew. */
  private async endBackground({ server, background }: Started) {
    const { host } = this;

    this.started = null;
    this.host = this.newHost();
    await runInHost(host, async () => {
      background?.work.stop();
      await server.stopBackground();
    });
  }

  /** A replaced copy hears nothing of a new deploy: without a tick it ends its work by itself. */
  private async endIfReplaced() {
    const started = await this.started?.catch(() => null);

    if (!started) return;

    this.awaitTick(() => {
      this.endBackground(started).catch((error: unknown) => {
        started.server.log.error({ err: error }, 'a replaced background core could not end');
      });
    });
  }

  /**
   * The background core's tick. It works while its deploy runs. After that it ends its jobs, sends
   * the cores of its deploy live updates for as long as they ask, and then stops.
   */
  private async work(byCron: boolean) {
    // However long the work takes to start: it counts from the end of the tick.
    clearTimeout(this.noTick);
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
      if (!started.background) return false;

      const { relay, work } = started.background;

      const say = () =>
        deploysCore().announce({ deploy: this.deploy, byCron, works: work.works() });

      let turn = await say();

      // Whoever starts the work asks again once it has: until then cron's word stands.
      if (turn === 'replaced' && work.isStarting()) return false;

      if (turn !== 'replaced' && !work.works() && (await work.start())) turn = await say();

      if (turn === 'replaced') work.stop();

      relay.setReplaced(turn === 'replaced');

      if (turn !== 'replaced' || relay.isFollowed() || !work.isOver()) return false;

      await this.endBackground(started);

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

  /** Starts it, and answers at once how far it is. */
  prepare(): Promise<'ready' | 'starting' | 'other-code'> {
    if (!this.hasOwnCode) return Promise.resolve('other-code');

    if (this.isReady) return Promise.resolve('ready');

    this.serve(async () => {
      this.isReady = this.relay !== null && (await this.askWhetherRun()) === true;
    }).catch(() => {
      // Logged as it failed. A call sent here gets the same error.
      this.isReady = false;
    });

    return Promise.resolve('starting');
  }

  /** Announces a call: it doesn't stop before that arrives. */
  expectCall() {
    this.expected = Date.now();

    return Promise.resolve();
  }

  /** Has it start on the code of its deploy, once nothing calls it. */
  startAnew() {
    if (!this.hasOwnCode) this.stopOnceQuiet();

    return Promise.resolve();
  }

  /** Whether it has started, without starting it. */
  isUp() {
    return Promise.resolve(this.started !== null);
  }

  /** Sends the core with this role live updates for a while: only the background core can. */
  async follow(role: string) {
    if (!this.hasOwnCode) {
      this.stopOnceQuiet();

      throw new Error('the background core runs the code of another deploy');
    }

    const isNew = !this.started;

    const followed = await this.run(({ background }) => {
      if (!background) throw new Error(`${this.name.role} is not the background core`);

      return background.relay.follow(role);
    });

    // Its first tick starts the rest of its work.
    if (isNew) await this.ctx.storage.setAlarm(Date.now());

    return followed;
  }

  /** Runs a job the background core fetched. */
  runJob(name: string, job: RunningJob) {
    return this.serve((server) => server.runJobHere(name, job));
  }

  /** Goes on with a conversation a crash or a deploy cut off. */
  resumeAgent(conversation: Conversation) {
    return this.serve((server) => server.resumeAgent(conversation));
  }

  /** Takes a message for a conversation an agent works in here (`takeMessage`). */
  async takeMessage(...[message, waits]: Parameters<HandMessage>): ReturnType<HandMessage> {
    return this.started ? this.run(({ server }) => server.takeMessage(message, waits)) : null;
  }

  /** Runs `tell` when the core runs: one that stopped has nobody to tell. */
  private async hear(tell: (server: Server) => void) {
    if (this.started) await this.run(({ server }) => tell(server));
  }

  /** Takes one live update from the background core. */
  liveSignal(payload: string) {
    return this.hear((server) => server.liveHub().receive(payload));
  }

  liveState(connected: boolean) {
    return this.hear((server) => server.liveHub().setConnected(connected));
  }

  liveMissed() {
    return this.hear((server) => server.liveHub().missed());
  }

  /** A newer deploy runs: browsers' streams move to its cores. */
  replace() {
    return this.hear((server) => server.liveHub().setReplaced(true));
  }
}
