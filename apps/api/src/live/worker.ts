import { DurableObject } from 'cloudflare:workers';
import { LIVE_PING, LIVE_PONG, LIVE_REOPEN } from '@erxes/core-contract/stream';
import { ID_HEADER, type LiveRoom } from './room';

/** Core says every half minute whom it serves here; without its word it is gone. */
const SILENT_MS = 75_000;

/** Closes one core knows nothing of: its browser may have missed something. */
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

    this.ctx.acceptWebSocket(ours, [request.headers.get(ID_HEADER) ?? '']);
    await this.ctx.storage.setAlarm(Date.now() + SILENT_MS);

    const upgrade: UpgradeInit = { status: 101, webSocket: browser };

    return new Response(null, upgrade);
  }

  tell(told: [id: string, message: string][]) {
    for (const [id, message] of told)
      for (const socket of this.ctx.getWebSockets(id))
        // One that is closing hears no more: sending to it fails.
        if (socket.readyState === WebSocket.OPEN) socket.send(message);

    return Promise.resolve();
  }

  end(ids: string[]) {
    for (const id of ids) this.ctx.getWebSockets(id).forEach((socket) => socket.close(LIVE_REOPEN));

    return Promise.resolve();
  }

  async keep(ids: string[]) {
    const known = new Set(ids);

    const here = this.ctx.getWebSockets().map((socket) => ({
      socket,
      id: this.ctx.getTags(socket)[0] ?? '',
    }));

    for (const { socket, id } of here) if (!known.has(id)) socket.close(LOST);

    await this.ctx.storage.setAlarm(Date.now() + SILENT_MS);

    return here.flatMap(({ id }) => (known.has(id) ? [id] : []));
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
