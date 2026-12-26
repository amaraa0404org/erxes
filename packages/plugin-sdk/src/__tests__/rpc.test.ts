import { createServer } from 'node:http';
import { createORPCClient } from '@orpc/client';
import { oc } from '@orpc/contract';
import { implement, ORPCError, type RouterClient } from '@orpc/server';
import { createTanstackQueryUtils } from '@orpc/tanstack-query';
import { QueryClient } from '@tanstack/query-core';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vite-plus/test';
import { pluginLink } from '../link';
import { pluginRpcHandler } from '../rpc';

let letSlowAnswer = () => {};

const os = implement({
  me: oc,
  list: oc,
  missing: oc,
  broken: oc,
  slow: oc,
  yearly: oc,
  remove: oc,
});

const router = os.router({
  me: os.me.handler(() => 'me'),
  list: os.list.handler(() => ['one']),
  missing: os.missing.handler(() => {
    throw new ORPCError('NOT_FOUND');
  }),
  broken: os.broken.handler(() => {
    throw new Error('no database');
  }),
  slow: os.slow.handler(
    () =>
      new Promise<string>((resolve) => {
        letSlowAnswer = () => resolve('slow');
      }),
  ),
  yearly: os.yearly.handler(() => 'a long report'),
  remove: os.remove.handler(() => 'removed'),
});

const info = vi.fn<(line: { call: string; status: number }, message: string) => void>();
const handler = pluginRpcHandler(router, { logger: { info } });

const server = createServer((req, res) => {
  void handler.handle(req, res, { prefix: '/api/rpc', context: {} });
});

let api = '';

const asked = vi.fn<(path: string) => void>();

const link = pluginLink(
  async (path, init) => {
    asked(path);

    return fetch(new URL(`/api/${path}`, api), init);
  },
  { alone: ['yearly'] },
);

const client: RouterClient<typeof router> = createORPCClient(link);
const orpc = createTanstackQueryUtils(client);
const queries = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const paths = () => asked.mock.calls.map(([path]) => path);

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  const address = server.address();

  if (!address || typeof address === 'string') throw new Error('no port');

  api = `http://127.0.0.1:${address.port}`;
});

afterEach(() => {
  asked.mockClear();
  info.mockClear();
});

afterAll(() => server.close());

it('sends what is read at the same moment as one request, always to one address', async () => {
  const [first, second] = [queries(), queries()];

  expect(
    await Promise.all([first.query(orpc.me.queryOptions()), first.query(orpc.list.queryOptions())]),
  ).toEqual(['me', ['one']]);
  expect(
    await Promise.all([
      second.query(orpc.list.queryOptions()),
      second.query(orpc.me.queryOptions()),
    ]),
  ).toEqual([['one'], 'me']);
  expect(paths()).toEqual(['rpc/__batch__', 'rpc/__batch__']);
});

it('gives each read its own answer, also when others fail', async () => {
  const cache = queries();

  const answers = await Promise.allSettled([
    cache.query(orpc.missing.queryOptions()),
    cache.query(orpc.list.queryOptions()),
    cache.query(orpc.broken.queryOptions()),
    cache.query(orpc.me.queryOptions()),
  ]);

  expect(answers).toMatchObject([
    { reason: { code: 'NOT_FOUND', status: 404 } },
    { value: ['one'] },
    { reason: { code: 'INTERNAL_SERVER_ERROR' } },
    { value: 'me' },
  ]);
  expect(paths()).toEqual(['rpc/__batch__']);
});

it('does not hold a quick answer back for a slow one', async () => {
  const cache = queries();
  const slow = cache.query(orpc.slow.queryOptions());

  expect(await cache.query(orpc.me.queryOptions())).toBe('me');
  expect(paths()).toEqual(['rpc/__batch__']);

  letSlowAnswer();
  expect(await slow).toBe('slow');
});

it('sends changes to their own address, and a long report to the shared one by itself', async () => {
  const cache = queries();
  const remove = () => cache.getMutationCache().build(cache, orpc.remove.mutationOptions());

  await Promise.all([
    remove().execute(undefined),
    remove().execute(undefined),
    cache.query(orpc.yearly.queryOptions()),
    cache.query(orpc.me.queryOptions()),
  ]);
  expect(paths().toSorted()).toEqual([
    'rpc/__batch__',
    'rpc/__batch__',
    'rpc/remove',
    'rpc/remove',
  ]);
});

it('gives a read by itself its own answer or failure from the shared address', async () => {
  const cache = queries();

  expect(await cache.query(orpc.list.queryOptions())).toEqual(['one']);
  await expect(cache.query(orpc.missing.queryOptions())).rejects.toMatchObject({
    code: 'NOT_FOUND',
    status: 404,
  });
  expect(paths()).toEqual(['rpc/__batch__', 'rpc/__batch__']);
  expect(info.mock.calls.map(([{ call, status }]) => `${call} ${status}`)).toEqual([
    '/api/rpc/list 200',
    '/api/rpc/missing 404',
  ]);
});

it('says why the API refused a read before looking at it', async () => {
  const refused = createTanstackQueryUtils(
    createORPCClient<typeof client>(
      pluginLink(() =>
        Promise.resolve(
          Response.json(
            {
              json: { defined: false, code: 'UNAUTHORIZED', status: 401, message: 'Sign in again' },
            },
            { status: 401 },
          ),
        ),
      ),
    ),
  );

  await expect(queries().query(refused.me.queryOptions())).rejects.toMatchObject({
    code: 'UNAUTHORIZED',
    message: 'Sign in again',
  });
});

it('stops a read by itself when nobody waits for it any more', async () => {
  const cache = queries();
  const signals: (AbortSignal | null | undefined)[] = [];

  const waiting = createTanstackQueryUtils(
    createORPCClient<typeof client>(
      pluginLink((_, { signal }) => {
        signals.push(signal);

        return new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => reject(new Error('stopped')));
        });
      }),
    ),
  );

  const read = cache.query(waiting.me.queryOptions());

  await vi.waitFor(() => expect(signals).toHaveLength(1));
  await Promise.all([cache.cancelQueries(), expect(read).rejects.toThrow('CancelledError')]);
  expect(signals[0]?.aborted).toBe(true);
});

it('logs a line for each call of a shared request', async () => {
  const cache = queries();

  await Promise.allSettled([
    cache.query(orpc.me.queryOptions()),
    cache.query(orpc.missing.queryOptions()),
    cache.query(orpc.broken.queryOptions()),
  ]);
  expect(info.mock.calls.map(([{ call, status }]) => `${call} ${status}`).toSorted()).toEqual([
    '/api/rpc/broken 500',
    '/api/rpc/me 200',
    '/api/rpc/missing 404',
  ]);
});
