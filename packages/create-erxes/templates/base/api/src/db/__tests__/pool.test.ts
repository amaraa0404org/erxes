import { expect, test, vi } from 'vite-plus/test';
import { config } from '#/config.ts';
import { perRequest, RequestPool } from '#/db/pool.ts';

const pool = new RequestPool({ connectionString: config.dataUrl, max: 1 });

// The test database is dropped while these connections are open; in a Worker, Cloudflare closes them.
pool.on('error', vi.fn());

const connection = async () => {
  const { rows } = await pool.query<{ pid: number }>('select pg_backend_pid() as pid');

  return rows[0]?.pid;
};

const request = () => perRequest(async () => [await connection(), await connection()]);

test('a Worker request keeps its connection and never uses another request’s', async () => {
  const [[first, again], [other]] = await Promise.all([request(), request()]);

  expect(first).toBeTypeOf('number');
  expect(again).toBe(first);
  expect(other).not.toBe(first);
});

/** Postgres ends the connection while it is borrowed; then the pool gives a new one. */
const closedWhileBorrowed = async () => {
  const borrowed = await pool.connect();

  await expect(borrowed.query('select pg_terminate_backend(pg_backend_pid())')).rejects.toThrow(
    'terminating connection',
  );
  await expect(borrowed.query('select 1')).rejects.toThrow(/connection/i);
  borrowed.release(true);

  return connection();
};

test('a borrowed connection that Postgres closes fails only its own queries', async () => {
  expect(await closedWhileBorrowed()).toBeTypeOf('number');
  expect(await perRequest(closedWhileBorrowed)).toBeTypeOf('number');
});

test('outside a Worker every query shares the pool', async () => {
  expect(await connection()).toBe(await connection());

  await pool.end();
});
