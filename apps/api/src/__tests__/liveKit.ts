import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import { jwtVerify } from 'jose';
import { afterAll, beforeAll } from 'vite-plus/test';
import { z } from 'zod';
import { config } from '~/config';

const SECRET = 'a-test-secret-of-thirty-two-characters';

/**
 * LiveKit's room service as core uses it: opening and closing rooms. `settings` are the ones that
 * lead a core in another runtime to it, once it listens.
 */
export const useLiveKit = () => {
  const opened: string[] = [];
  const closed: string[] = [];
  const state = { down: false };
  const settings: Record<string, string> = {};
  let server: Server;

  const answer = (path: string, body: unknown): [number, unknown] => {
    if (state.down) return [400, { code: 'invalid_argument', msg: 'down' }];

    if (path.endsWith('/CreateRoom')) {
      opened.push(z.object({ name: z.string() }).parse(body).name);

      return [200, {}];
    }

    closed.push(z.object({ room: z.string() }).parse(body).room);

    return [200, {}];
  };

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = '';

      req.on('data', (chunk: Buffer) => {
        body += chunk.toString();
      });
      req.on('end', () => {
        const [status, data] = answer(req.url ?? '', JSON.parse(body));

        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(data));
      });
    }).listen(0);
    await once(server, 'listening');

    const address = server.address();

    if (!address || typeof address === 'string') throw new Error('not listening on a port');

    const url = `http://127.0.0.1:${address.port}`;

    Object.assign(config.chat.calls, { url, apiKey: 'test-key', apiSecret: SECRET });
    Object.assign(settings, {
      LIVEKIT_URL: url,
      LIVEKIT_API_KEY: 'test-key',
      LIVEKIT_API_SECRET: SECRET,
    });
  });

  afterAll(() => {
    Object.assign(config.chat.calls, { url: undefined, apiKey: undefined, apiSecret: undefined });
    server.close();
  });

  return { opened, closed, state, settings };
};

/** What a member's key to a call lets them do. */
export const opens = async (token: string) => {
  const { payload } = await jwtVerify(token, new TextEncoder().encode(SECRET));

  return payload;
};
