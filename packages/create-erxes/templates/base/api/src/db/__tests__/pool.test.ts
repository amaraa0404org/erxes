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

test('outside a Worker every query shares the pool', async () => {
  expect(await connection()).toBe(await connection());

  await pool.end();
});
