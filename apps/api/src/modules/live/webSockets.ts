import { createServer, type IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { LIVE_PING, LIVE_PONG, LIVE_REFUSED, LIVE_REOPEN } from '@erxes/core-contract/liveSocket';
import type { Express } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { type Admitted, admit } from './listen';
import { askToJoin } from './openStream';

/** A browser pings every 25 s, in a tab nobody looks at once a minute; one that doesn't is gone. */
const GONE_MS = 120_000;

/** How long a browser may take to answer that its stream ended: one that sleeps never does. */
const GOODBYE_MS = 2000;

const follow = (socket: WebSocket, { start, leave }: Admitted) => {
  const giveUp = setTimeout(() => socket.terminate(), GONE_MS);

  // Whatever is wrong with it ends in `close`.
  socket.on('error', () => socket.terminate());
  socket.on('message', (said) => {
    giveUp.refresh();

    if (Buffer.isBuffer(said) && said.toString() === LIVE_PING) socket.send(LIVE_PONG);
    else socket.close(LIVE_REFUSED);
  });
  socket.on('close', () => {
    clearTimeout(giveUp);
    leave();
  });

  start({
    say: (message) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
    },
    end: () => {
      socket.close(LIVE_REOPEN, String(Date.now()));
      setTimeout(() => socket.terminate(), GOODBYE_MS);
    },
  });
};

/**
 * The Node server of core's app, with live updates over WebSockets. A handshake is a request like
 * any other: it goes through the app, which answers with an error or lets the listener in
 * (`askToJoin`). Any other upgrade stays an ordinary request: Java asks for h2c with its first call.
 */
export const serverOf = (app: Express) => {
  const server = createServer(
    { shouldUpgradeCallback: (req) => req.headers.upgrade?.toLowerCase() === 'websocket' },
    app,
  );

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

    // Node leaves a broken connection to whoever takes the upgrade: unheard, it ends the process.
    socket.on('error', () => socket.destroy());

    const refusal = new ServerResponse(req);

    // Closed after an answer that is no handshake.
    refusal.shouldKeepAlive = false;
    refusal.assignSocket(socket);
    refusal.on('finish', () => socket.end());

    askToJoin(
      (guest, known, res) => {
        const admitted = admit(guest, known);

        refusal.detachSocket(socket);

        // Gone while core was asked.
        if (socket.destroyed) {
          admitted.leave();

          return;
        }

        socket.on('close', admitted.leave);
        cookies.set(req, [res.getHeader('set-cookie') ?? []].flat().map(String));
        sockets.handleUpgrade(req, socket, head, (opened) => follow(opened, admitted));
      },
      () => {
        app(req, refusal);
      },
    );
  });

  return server;
};
