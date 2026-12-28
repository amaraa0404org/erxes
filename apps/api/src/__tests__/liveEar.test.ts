import { once } from 'node:events';
import { connect, createServer, type Socket } from 'node:net';
import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { openEar } from '~/modules/live/ear';
import { adminDb, testDatabaseUrl, useTestDatabase } from './db';

const NAME = 'test-ear';

const announce = (what: string) => adminDb().execute(sql`select pg_notify('core_live', ${what})`);

const open = async () =>
  (
    await adminDb().execute<{ pid: number }>(sql`
      select pid from pg_stat_activity
      where datname = current_database() and application_name = ${NAME}
    `)
  ).rows;

/** Postgres's address through a relay that can stop passing anything on, and says nothing of it. */
const relay = async () => {
  const { hostname, port } = new URL(testDatabaseUrl());
  const pairs: [Socket, Socket][] = [];

  const server = createServer((near) => {
    const far = connect(Number(port || 5432), hostname);

    pairs.push([near, far]);
    near.pipe(far).pipe(near);
    near.on('error', () => far.destroy());
    far.on('error', () => near.destroy());
  });

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  const address = server.address();
  const url = new URL(testDatabaseUrl());

  url.hostname = '127.0.0.1';
  url.port = typeof address === 'object' && address ? String(address.port) : '';

  return {
    url: url.href,
    fallSilent: () =>
      pairs.forEach(([near, far]) => {
        near.unpipe(far);
        far.unpipe(near);
      }),
    stop: async () => {
      pairs.flat().forEach((socket) => socket.destroy());
      server.close();
    },
  };
};

describe('the connection that hears live updates', { timeout: 60_000 }, () => {
  useTestDatabase();

  const closing: (() => Promise<void>)[] = [];

  afterEach(async () => {
    await Promise.all(closing.splice(0).map((close) => close()));
  });

  const listen = async (url = testDatabaseUrl()) => {
    const said: string[] = [];

    const ear = openEar(
      { connectionString: url, application_name: NAME },
      {
        signal: (payload) => said.push(payload),
        listening: () => said.push('listening'),
        lost: () => said.push('lost'),
      },
    );

    closing.push(ear.close);
    await vi.waitFor(() => expect(said).toEqual(['listening']), { timeout: 10_000 });

    return { ear, said };
  };

  it('says that it was lost, and listens again', async () => {
    const { ear, said } = await listen();

    await announce('one');
    await vi.waitFor(() => expect(said).toEqual(['listening', 'one']));
    await adminDb().execute(sql`
      select pg_terminate_backend(pid) from pg_stat_activity
      where datname = current_database() and application_name = ${NAME}
    `);
    await vi.waitFor(() => expect(said).toEqual(['listening', 'one', 'lost', 'listening']), {
      timeout: 10_000,
    });
    await announce('two');
    await vi.waitFor(() => expect(said.at(-1)).toBe('two'));

    await ear.close();
    await vi.waitFor(async () => expect(await open()).toEqual([]));
    expect(said.at(-1)).toBe('two');
  });

  it('notices a connection that broke without a word', async () => {
    const { url, fallSilent, stop } = await relay();

    closing.push(stop);

    const { said } = await listen(url);

    fallSilent();
    // It asks every 10 s, and waits 5 for the answer.
    await vi.waitFor(() => expect(said).toEqual(['listening', 'lost', 'listening']), {
      timeout: 25_000,
      interval: 200,
    });
  });

  it('stays closed when it is closed before it listens', async () => {
    const said: string[] = [];

    const ear = openEar(
      { connectionString: testDatabaseUrl(), application_name: NAME },
      {
        signal: (payload) => said.push(payload),
        listening: () => said.push('listening'),
        lost: () => said.push('lost'),
      },
    );

    await ear.close();
    await vi.waitFor(async () => expect(await open()).toEqual([]));
    expect(said).toEqual([]);
  });
});
