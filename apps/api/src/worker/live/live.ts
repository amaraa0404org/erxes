import { DurableObject, type DurableObjectState } from 'cloudflare:workers';
import { LIVE_PING, LIVE_PONG, LIVE_REFUSED, LIVE_REOPEN } from '@erxes/core-contract/liveSocket';
import { withoutValues } from '@erxes/plugin-sdk/logger';
import { inOrder, partsOf } from '~/lib/sequence';
import { hear, keyOf } from '~/modules/live/guests';
import type { Known } from '~/modules/live/recent';
import type { LiveSignal } from '~/modules/live/signals';
import { type Checked, type Heard, RECHECKED_AT_ONCE, Stream } from '~/modules/live/stream';
import type { LiveEnv } from './bindings';
import { handOuts } from './handOuts';
import { log } from './log';
import { keysOf, type LiveRoom, type RoomWatcher, SOCKET_HEADER, type Ticket } from './rooms';
import { DONE, isOpen, keep, type Kept, LOST, type RoomSocket, say } from './sockets';

/** How often a room asks core whether its guests may still listen. */
const CHECK_MS = 60_000;

/** A browser pings every 25 s, in a tab nobody looks at once a minute; one that doesn't is gone. */
const GONE_MS = 120_000;

const unsureOf = (socket: RoomSocket) => socket.deserializeAttachment().unsure;

/**
 * One room of live updates (`roomOf`): it holds its browsers' WebSockets and tells them what the
 * doorbell hears. It sleeps while nothing changes: Cloudflare keeps the connections and answers
 * pings. Every minute it wakes to ask core whether its guests may still listen.
 */
export class Live extends DurableObject implements LiveRoom {
  private readonly streams = new WeakMap<RoomSocket, Stream>();
  private readonly opened = handOuts();
  /**
   * Those that wait for the doorbell's answer (`open`), and what it said to every room meanwhile.
   * They hear signals already, but no check looks at them: they begin with that answer.
   */
  private readonly opening = new Map<RoomSocket, Heard | null>();
  /** One stub, so that the doorbell gets this room's calls in their order; a new one after it failed. */
  private watcher: RoomWatcher | null = null;

  constructor(
    ctx: DurableObjectState,
    private readonly bound: LiveEnv,
  ) {
    super(ctx, bound);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(LIVE_PING, LIVE_PONG));
  }

  private get name() {
    return this.ctx.id.name ?? '';
  }

  /** The open WebSockets: all, or one guest's (`keyOf`). */
  private sockets(key?: string) {
    return this.ctx.getWebSockets<Kept>(key).filter(isOpen);
  }

  /** Those that have begun. */
  private settled() {
    return this.sockets().filter((socket) => !this.opening.has(socket));
  }

  private streamOf(socket: RoomSocket) {
    const known = this.streams.get(socket);

    if (known) return known;

    const stream = new Stream(socket.deserializeAttachment().guest, {
      say: (message) => say(socket, message),
      end: () => socket.close(LIVE_REOPEN, String(Date.now())),
    });

    this.streams.set(socket, stream);

    return stream;
  }

  private async askDoorbell<T>(ask: (doorbell: RoomWatcher) => Promise<T>) {
    const { DOORBELL, CORE_LOCATION } = this.bound;

    if (!DOORBELL) throw new Error('erxes-live is not bound to the doorbell yet');

    this.watcher ??= DOORBELL.getByName(
      'doorbell',
      CORE_LOCATION ? { locationHint: CORE_LOCATION } : {},
    );

    try {
      return await ask(this.watcher);
    } catch (error) {
      this.watcher = null;

      throw error;
    }
  }

  /** Has the doorbell tell this room what its guests hear of. */
  private watch(known: Known | null) {
    const keys = keysOf(this.sockets().map((socket) => this.streamOf(socket).guest));

    return this.askDoorbell((doorbell) => doorbell.watchRoom(this.name, keys, known));
  }

  private async setCheck() {
    if ((await this.ctx.storage.getAlarm()) === null)
      await this.ctx.storage.setAlarm(Date.now() + CHECK_MS);
  }

  /** Once nobody is left nothing wakes this room, until somebody comes. */
  private async restIfEmpty() {
    // Nothing may come between this and the two calls: whoever comes after them asks for both again.
    if (this.sockets().length > 0) return false;

    await Promise.all([
      this.ctx.storage.deleteAlarm(),
      this.askDoorbell((doorbell) => doorbell.unwatchRoom(this.name)).catch((error: unknown) => {
        // The doorbell learns it when it next has something to tell (`tell`).
        log.warn({ err: error }, 'an empty room could not tell the doorbell');
      }),
    ]);

    return true;
  }

  private closeGone() {
    for (const socket of this.settled()) {
      const pinged = this.ctx.getWebSocketAutoResponseTimestamp(socket)?.getTime();

      if (Date.now() - (pinged ?? socket.deserializeAttachment().openedAt) > GONE_MS)
        socket.close(LOST);
    }
  }

  async open({ guest, known, limits }: Ticket) {
    const key = keyOf(guest);

    this.closeGone();

    if (this.sockets().length >= limits.room || this.sockets(key).length >= limits.guest)
      return null;

    const { 0: browser, 1: ours } = new WebSocketPair<Kept>();

    this.ctx.acceptWebSocket(ours, [key]);
    this.opening.set(ours, null);

    try {
      // It throws for a person in hundreds of workspaces, whose browser polls.
      ours.serializeAttachment({ guest, openedAt: Date.now(), run: null, unsure: 0 });

      // In the room first: from the doorbell's answer on, it is told what changes.
      const [{ missed, ...heard }] = await Promise.all([this.watch(known), this.setCheck()]);

      const newer = this.opening.get(ours);

      this.streamOf(ours).begin(newer ?? heard, newer ? null : missed);
    } catch (error) {
      ours.close(LOST);
      await this.restIfEmpty();

      throw withoutValues(error);
    } finally {
      this.opening.delete(ours);
    }

    const id = this.opened.put(browser, ours);

    // Said while it opened: the check passed it by.
    if (unsureOf(ours) > 0) await this.ctx.storage.setAlarm(Date.now());

    return id;
  }

  override async fetch(request: Request) {
    const webSocket = this.opened.take(request.headers.get(SOCKET_HEADER) ?? '');

    if (!webSocket) return new Response(null, { status: 404 });

    const upgrade: UpgradeInit = { status: 101, webSocket };

    return new Response(null, upgrade);
  }

  async tell(signals: LiveSignal[]) {
    const unsure = this.sockets().filter((socket) => {
      const stream = this.streamOf(socket);

      return signals.filter((signal) => hear(stream.guest, signal, stream)).length > 0;
    });

    unsure.forEach((socket) => keep(socket, { unsure: unsureOf(socket) + 1 }));

    // The alarm asks, for many at once, and begins a new chain of calls: Cloudflare ends long ones.
    if (unsure.length > 0) await this.ctx.storage.setAlarm(Date.now());

    return { active: this.sockets().length };
  }

  async beginAgain(heard: Heard) {
    this.settled().forEach((socket) => this.streamOf(socket).beginAgain(heard));
    this.opening.forEach((_, socket) => this.opening.set(socket, heard));

    return { active: this.sockets().length };
  }

  /** Asks core about these guests, and answers the WebSockets it could tell of. */
  private async recheck(sockets: RoomSocket[]) {
    const { AUTH } = this.bound;

    try {
      if (!AUTH) throw new Error('erxes-live is not bound to core yet');

      const checked = await AUTH.recheck(sockets.map((socket) => this.streamOf(socket).guest));

      sockets.forEach((socket, index) => this.learn(socket, checked[index] ?? {}));

      return sockets;
    } catch (error) {
      log.warn({ err: error, streams: sockets.length }, 'could not re-check who listens');

      return [];
    }
  }

  private learn(socket: RoomSocket, checked: Checked) {
    if (!isOpen(socket)) return;

    const stream = this.streamOf(socket);
    const { guest } = stream;

    stream.learn(checked);

    if (stream.guest !== guest) keep(socket, { guest: stream.guest });
  }

  /** Says again that this room is here, and to its browsers what the doorbell can tell them now. */
  private async watchAgain() {
    const heard = await this.watch(null).then(
      ({ mode, at, run }): Heard => ({ mode, at, run }),
      (error: unknown) => {
        log.warn({ err: error }, 'a room could not reach the doorbell: its browsers poll');

        return null;
      },
    );

    for (const socket of this.settled()) {
      const { run } = socket.deserializeAttachment();

      // The doorbell began again, and this room didn't hear of it; or it hears nothing now.
      if (run !== (heard?.mode === 'live' ? heard.run : null))
        this.streamOf(socket).beginAgain(
          heard ?? { mode: 'polling', at: Date.now(), run: run ?? '' },
        );
    }
  }

  async alarm() {
    this.closeGone();

    if (await this.restIfEmpty()) return;

    // `tell` may count more while core and the doorbell are asked.
    const asked = new Map(this.settled().map((socket) => [socket, unsureOf(socket)]));

    const answered: RoomSocket[] = [];

    await inOrder(partsOf([...asked.keys()], RECHECKED_AT_ONCE), async (sockets) => {
      answered.push(...(await this.recheck(sockets)));
    });
    await this.watchAgain();

    // The doorbell knows their new workspaces by now, so their first notifications are heard.
    for (const socket of answered) this.sayWorkspaces(socket, asked.get(socket) ?? 0);

    if (await this.restIfEmpty()) return;

    // Those core couldn't tell of wait for the next check.
    const isUnsure = this.settled().some((socket) => unsureOf(socket) > (asked.get(socket) ?? 0));

    await this.ctx.storage.setAlarm(isUnsure ? Date.now() : Date.now() + CHECK_MS);
  }

  /** Tells a person whose workspaces were unsure, and were read since, to refetch them. */
  private sayWorkspaces(socket: RoomSocket, asked: number) {
    if (asked === 0 || !isOpen(socket)) return;

    this.streamOf(socket).changed('workspaces');

    if (unsureOf(socket) === asked) keep(socket, { unsure: 0 });
  }

  /** Only pings are for here, and Cloudflare answers those: anything else keeps this room awake. */
  webSocketMessage(socket: RoomSocket) {
    socket.close(LIVE_REFUSED);
  }

  async webSocketClose(socket: RoomSocket) {
    // Cloudflare answers the browser's goodbye itself only ten seconds later.
    socket.close(DONE);
    this.streams.get(socket)?.leave();
    await this.restIfEmpty();
  }

  async webSocketError(socket: RoomSocket) {
    await this.webSocketClose(socket);
  }
}
