import { DurableObject } from 'cloudflare:workers';
import { LIVE_PING, LIVE_PONG, LIVE_REFUSED, LIVE_REOPEN } from '@erxes/core-contract/stream';
import { type Ended, ID_HEADER, type LiveRoom, RUN_HEADER, type Told } from './room';

/** Core says every minute whom it serves here; without its word it is gone. */
const SILENT_MS = 150_000;

/** A browser pings every 25 s, in a tab nobody looks at once a minute; one that doesn't is gone. */
const GONE_MS = 120_000;

/** One opened since core wrote down whom it serves is not in its list yet. */
const NEW_MS = 10_000;

/** Closes one that core knows nothing of, or whose browser is gone: it may have missed something. */
const LOST = 1013;

/**
 * Holds browsers' WebSockets while nobody else runs: Cloudflare keeps the connections and answers
 * pings, and starts this object only when core has something to say. It is a Worker of its own, so
 * it starts without core's modules, and core can go back to a version before it.
 */
export class Live extends DurableObject implements LiveRoom {
  constructor(...[ctx, env]: ConstructorParameters<typeof DurableObject>) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(LIVE_PING, LIVE_PONG));
  }

  /** Takes a connection core let in, under the id core knows it by. */
  override async fetch(request: Request) {
    const { 0: browser, 1: ours } = new WebSocketPair();

    this.ctx.acceptWebSocket(ours, [
      request.headers.get(ID_HEADER) ?? '',
      request.headers.get(RUN_HEADER) ?? '',
      String(Date.now()),
    ]);
    await this.ctx.storage.setAlarm(Date.now() + SILENT_MS);

    const upgrade: UpgradeInit = { status: 101, webSocket: browser };

    return new Response(null, upgrade);
  }

  tell(told: Told[], ended: Ended) {
    for (const [message, ids] of told)
      for (const id of ids)
        for (const socket of this.ctx.getWebSockets(id))
          // One that is closing hears no more: sending to it fails.
          if (socket.readyState === WebSocket.OPEN) socket.send(message);

    for (const id of ended.ids)
      this.ctx.getWebSockets(id).forEach((socket) => socket.close(LIVE_REOPEN, String(ended.at)));

    return Promise.resolve();
  }

  async keep(run: string, ids: string[]) {
    const known = new Set(ids);
    const here: string[] = [];

    for (const socket of this.ctx.getWebSockets()) {
      const [id = '', letInBy = '', openedAt] = this.ctx.getTags(socket);
      const heard = this.ctx.getWebSocketAutoResponseTimestamp(socket)?.getTime();
      const isGone = Date.now() - (heard ?? Number(openedAt)) > GONE_MS;
      const isNew = letInBy === run && Date.now() - Number(openedAt) < NEW_MS;

      if (known.has(id) && !isGone) here.push(id);
      // The name of a run that started later sorts after this one's.
      else if (letInBy <= run && !isNew) socket.close(LOST);
    }

    await this.ctx.storage.setAlarm(Date.now() + SILENT_MS);

    return here;
  }

  /** Only pings are for here, and Cloudflare answers those: anything else keeps this object awake. */
  webSocketMessage(socket: HeldWebSocket) {
    socket.close(LIVE_REFUSED);
  }

  /** A browser went away: it waits for the same from here. */
  webSocketClose(socket: HeldWebSocket) {
    socket.close(1000);
  }

  alarm() {
    this.ctx.getWebSockets().forEach((socket) => socket.close(LOST));
  }
}

export default {
  fetch: () => new Response(null, { status: 404 }),
};
