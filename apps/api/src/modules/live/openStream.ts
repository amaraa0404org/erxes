import { AsyncLocalStorage } from 'node:async_hooks';
import type { StreamMessage } from '@erxes/core-contract';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { isCrossSite } from '~/http/crossSite';
import { fail } from '~/http/errors';
import { every } from './every';
import type { Guest } from './guests';
import { admit } from './listen';
import type { Known } from './recent';

export const HEARTBEAT_MS = 25_000;

/** What a browser may say it knows (`Known`). */
const Asked = z.object({
  since: z.coerce.number(),
  run: z
    .string()
    .regex(/^[\w-]{1,80}$/)
    .nullable()
    .default(null),
});

const knownBy = (req: Request): Known => Asked.safeParse(req.query).data ?? { since: 0, run: null };

/** Takes a guest core lets in, or refuses them as any handler does. */
export type Join = (guest: Guest, known: Known, res: Response) => Promise<void> | void;

const joining = new AsyncLocalStorage<Join>();

/**
 * Asks core who a stream is for: `ask` sends its request through the app like any other, so the
 * same checks and errors apply, and `join` gets the guest when they may listen.
 */
export const askToJoin = <T>(join: Join, ask: () => T) => joining.run(join, ask);

/** A message as Server-Sent Events have it. */
export const asEvent = (message: StreamMessage) =>
  `event: ${message.event}\ndata: ${JSON.stringify('data' in message ? message.data : {})}\n\n`;

export const EVENTS_BEGIN = {
  headers: {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    // nginx and similar proxies must not buffer the stream.
    'X-Accel-Buffering': 'no',
  },
  // Reconnect after 3 s if the stream drops.
  body: 'retry: 3000\n\n',
};

const sendEvents: Join = (guest, known, res) => {
  const { start, leave } = admit(guest, known);

  res.req.socket.setTimeout(0).setNoDelay(true);
  res.writeHead(200, { ...EVENTS_BEGIN.headers, Connection: 'keep-alive' });
  res.write(EVENTS_BEGIN.body);
  start({ say: (message) => void res.write(asEvent(message)), end: () => void res.end() });

  // Comments keep proxies and load balancers from closing an idle stream.
  const endHeartbeat = every(HEARTBEAT_MS, () => void res.write(': ping\n\n'));

  res.on('close', () => {
    endHeartbeat();
    leave();
  });
};

/**
 * Answers a stream's request: a browser's WebSocket (`askToJoin`), or, for apps that chat as a
 * member (`plugins.memberToken`), Server-Sent Events. `StreamMessage` is what either tells.
 */
export const openStream = async (req: Request, res: Response, guest: Guest) => {
  // Browsers let any site's page open a WebSocket, and send the cookie along.
  if (!req.headers.authorization && isCrossSite(req))
    throw fail('CROSS_SITE', 'Cross-site request blocked');

  const join = joining.getStore() ?? sendEvents;

  await join(guest, knownBy(req), res);
};
