import { type IncomingMessage, type Server, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { LIVE_PING, LIVE_PONG, LIVE_REOPEN } from '@erxes/core-contract';
import type { Express } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import type { Admitted } from './listen';
import { askToJoin } from './openStream';

/** A browser says something every 25 s; one in a tab nobody looks at, once a minute. */
const SILENT_MS = 150_000;

const follow = (socket: WebSocket, { start, leave }: Admitted) => {
  const giveUp = setTimeout(() => socket.terminate(), SILENT_MS);

  // Whatever is wrong with it ends in `close`.
  socket.on('error', () => socket.terminate());
  socket.on('message', (said) => {
    giveUp.refresh();

    if (Buffer.isBuffer(said) && said.toString() === LIVE_PING) socket.send(LIVE_PONG);
  });
  socket.on('close', () => {
    clearTimeout(giveUp);
    leave();
  });

  start({
    say: (message) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
    },
    end: () => socket.close(LIVE_REOPEN),
  });
};

/**
 * Live updates over WebSockets, where core is a Node server. A handshake is a request like any
 * other: it goes through the app, which answers with an error or lets the listener in (`askToJoin`).
 */
export const serveWebSockets = (server: Server, app: Express) => {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const cookies = new WeakMap<IncomingMessage, string[]>();

  // The session the request renewed, as any answer sends it.
  sockets.on('headers', (headers, req) => {
    for (const cookie of cookies.get(req) ?? []) headers.push(`Set-Cookie: ${cookie}`);
  });

  server.on('upgrade', (req, socket, head) => {
    if (!(socket instanceof Socket)) {
      socket.destroy();

      return;
    }

    const refusal = new ServerResponse(req);

    // Closed after an answer that is no handshake.
    refusal.shouldKeepAlive = false;
    refusal.assignSocket(socket);
    refusal.on('finish', () => socket.end());

    askToJoin(
      (admitted, res) => {
        refusal.detachSocket(socket);
        socket.on('close', admitted.leave);
        cookies.set(req, [res.getHeader('set-cookie') ?? []].flat().map(String));
        sockets.handleUpgrade(req, socket, head, (opened) => follow(opened, admitted));
      },
      () => {
        app(req, refusal);
      },
    );
  });
};
