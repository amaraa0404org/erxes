import { once } from 'node:events';
import { createRequire } from 'node:module';
import { WebSocketServer } from 'ws';
import { z } from 'zod';
import { fakeGateway, urlOf } from './fakeGateway';

/** What a bot sends: its heartbeat (1), and its token (2). */
const Said = z.object({ op: z.number(), d: z.unknown() });

const Identify = z.object({ token: z.string() });

/** What wrangler runs Workers with: its `fetch` opens WebSockets for them, as Node's doesn't. */
const miniflare = z
  .object({ fetch: z.custom<typeof fetch>() })
  .parse(createRequire(import.meta.resolve('wrangler'))('miniflare'));

/** How often a bot must say that it is still there. */
const HEARTBEAT_MS = 5000;

/** Discord's API, and its gateway on a free port, for bots that connect to it as erxes does. */
export const fakeDiscord = async () => {
  const server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  /** The tokens bots came with, in order. */
  const tokens: string[] = [];
  let beats = 0;

  const api = fakeGateway([['GET /users/@me', { id: '900', username: 'erxes-bot' }]]);

  server.on('connection', (socket) => {
    const send = (frame: unknown) => socket.send(JSON.stringify(frame));

    socket.on('message', (raw: Buffer) => {
      const { op, d } = Said.parse(JSON.parse(raw.toString()));

      if (op === 1) {
        beats += 1;
        send({ op: 11 });
      } else if (op === 2) {
        tokens.push(Identify.parse(d).token);
        send({ op: 0, s: 1, t: 'READY', d: {} });
      }
    });
    send({ op: 10, d: { heartbeat_interval: HEARTBEAT_MS } });
  });

  await once(server, 'listening');

  const address = server.address();

  if (typeof address === 'string' || !address) throw new Error('no TCP port');

  const host = `127.0.0.1:${address.port}`;

  return {
    url: `ws://${host}`,
    /** What a call to Discord answers, which a Worker's comes to as well; null for any other. */
    answer: (input: string | URL | Request, init?: RequestInit) => {
      const url = urlOf(input);

      if (url.startsWith('https://discord.com/api/')) return api.fetch(input, init);

      return url.startsWith(`http://${host}/`) ? miniflare.fetch(input, init) : null;
    },
    tokens,
    beats: () => beats,
    /** How many bots are connected. */
    connected: () => server.clients.size,
    /** A person writes in a channel that every bot reads. */
    says: (id: string, content: string) => {
      const author = { id: '42', username: 'dana' };
      const d = { id, channel_id: '555', content, author };

      for (const client of server.clients)
        client.send(JSON.stringify({ op: 0, s: 2, t: 'MESSAGE_CREATE', d }));
    },
    close: async () => {
      for (const client of server.clients) client.terminate();

      server.close();
      await once(server, 'close');
    },
  };
};
