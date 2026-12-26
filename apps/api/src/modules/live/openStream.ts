import { AsyncLocalStorage } from 'node:async_hooks';
import type { StreamMessage } from '@erxes/core-contract';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { isCrossSite } from '~/http/crossSite';
import { fail } from '~/http/errors';
import { onWorkers } from '~/lib/platform';
import { liveHub } from './hub';
import type { Admitted, Known, Streams } from './listen';
import type { Listener } from './stream';

const HEARTBEAT_MS = 25_000;

/** What a browser may say it knows (`Known`). */
const Asked = z.object({ since: z.coerce.number(), run: z.string().nullable().default(null) });

const knownBy = (req: Request): Known => Asked.safeParse(req.query).data ?? { since: 0, run: null };

/** Where a WebSocket's request goes. */
interface Join {
  /** Takes the listener it was let in as. */
  join: (admitted: Admitted, res: Response) => void;
  /** Who tells it things (`Known`), when that is not this server alone. */
  run?: string;
}

const joining = new AsyncLocalStorage<Join>();

/**
 * Asks core who a WebSocket is for: `ask` sends its request through the app like any other, so the
 * same checks and errors apply, and `join` gets the listener when it may listen.
 */
export const askToJoin = <T>(joined: Join, ask: () => T) => joining.run(joined, ask);

const asEvent = (message: StreamMessage) =>
  `event: ${message.event}\ndata: ${JSON.stringify('data' in message ? message.data : {})}\n\n`;

const sendEvents = (req: Request, res: Response, { start, leave }: Admitted) => {
  // A Worker has no socket to set these on, and needs neither.
  if (!onWorkers) req.socket.setTimeout(0).setNoDelay(true);
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    // nginx and similar proxies must not buffer the stream.
    'X-Accel-Buffering': 'no',
  });

  // Reconnect after 3 s if the stream drops.
  res.write('retry: 3000\n\n');
  start({ say: (message) => void res.write(asEvent(message)), end: () => void res.end() });

  // Comments keep proxies and load balancers from closing an idle stream.
  const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS);

  res.on('close', () => {
    clearInterval(heartbeat);
    leave();
  });
};

/**
 * Answers a stream's request: a browser's WebSocket (`askToJoin`), or, for apps that chat as a
 * member (`plugins.memberToken`), Server-Sent Events. `StreamMessage` is what either tells.
 */
export const openStream = <T extends Listener>(
  req: Request,
  res: Response,
  streams: Streams<T>,
  listener: T,
) => {
  const { join, run = liveHub().run } = joining.getStore() ?? {};

  // Browsers let any site's page open a WebSocket, and send the cookie along.
  if (join && !req.headers.authorization && isCrossSite(req))
    throw fail('CROSS_SITE', 'Cross-site request blocked');

  const admitted = streams.admit(listener, knownBy(req), run);

  if (join) join(admitted, res);
  else sendEvents(req, res, admitted);
};
