import { DrizzleQueryError } from 'drizzle-orm';
import express from 'express';
import { pino } from 'pino';
import { pinoHttp } from 'pino-http';
import { once } from 'node:events';
import { describe, expect, it, vi } from 'vite-plus/test';
import { keepError } from '#/keepError.ts';
import { loggerOptions } from '#/logger.ts';

/** The log of one request whose handler throws `error`. */
const logOf = async (error: Error) => {
  const lines: string[] = [];

  const server = express()
    .set('env', 'test')
    .use(
      pinoHttp({
        logger: pino({ hooks: loggerOptions.hooks }, { write: (line) => lines.push(line) }),
      }),
    )
    .get('/broken', () => {
      throw error;
    })
    .use(keepError)
    .listen(0, '127.0.0.1');

  await once(server, 'listening');

  const address = server.address();

  if (!address || typeof address === 'string') throw new Error('not listening on a port');

  const { status } = await fetch(`http://127.0.0.1:${address.port}/broken`);

  server.close();
  expect(status).toBe(500);
  await vi.waitFor(() => expect(lines.join('')).toContain('/broken'));

  return lines.join('');
};

describe('the log line of a request that broke', () => {
  it('says what was thrown', async () => {
    expect(await logOf(new Error('the file store is away'))).toContain('the file store is away');
  });

  it('says which query failed, never the values people typed', async () => {
    const cause = Object.assign(new Error('duplicate key value violates "one_email"'), {
      code: '23505',
      detail: 'Key (email)=(bat@example.com) already exists.',
    });

    const query = new DrizzleQueryError(
      'insert into people values ($1)',
      ['bat@example.com'],
      cause,
    );

    for (const error of [query, new Error('Could not save', { cause: query }), cause]) {
      const log = await logOf(error);

      expect(log).toContain('one_email');
      expect(log).toContain('23505');
      expect(log).not.toContain('bat@example.com');
    }

    expect(await logOf(query)).toContain('insert into people');
  });
});
