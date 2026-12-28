import { tags, withOrg } from '@erxes/core-db';
import { ORPCError } from '@orpc/server';
import { sql } from 'drizzle-orm';
import pino from 'pino';
import { describe, expect, it } from 'vite-plus/test';
import { loggerOptions } from '~/logger';
import { describeError } from '~/modules/jobs/queues';
import { useTestDatabase } from './db';
import { useTwoOrgs } from './support';

const SECRET = 'bat@secret-name.mn';

/** The error `query` fails with. */
const failure = async (query: () => Promise<unknown>): Promise<unknown> => {
  try {
    await query();
  } catch (error) {
    return error;
  }

  throw new Error('the statement did not fail');
};

/** The lines core's logger writes about it. */
const written = (error: unknown) => {
  const lines: string[] = [];

  const log = pino(
    { ...loggerOptions, level: 'info' },
    { write: (line) => lines.push(line) },
  ).child({ component: 'test' });

  log.error({ err: error, queue: 'test' }, 'it failed');
  log.error(error);
  log.error({ err: error });

  return lines;
};

/** Each holds the value somewhere else: in a parameter, in Postgres's detail, in its message. */
describe('a statement that failed, written down', () => {
  useTestDatabase();

  const t = useTwoOrgs();

  const statements = {
    'a value twice': () =>
      withOrg(t.ids.org, (tx) =>
        tx.insert(tags).values(
          ['one', 'two'].map((id) => ({
            id,
            orgId: t.ids.org,
            name: SECRET,
            type: 'customer' as const,
          })),
        ),
      ),
    'a value of the wrong type': () =>
      withOrg(t.ids.org, (tx) => tx.execute(sql`select ${SECRET}::text::uuid`)),
    'a search Postgres can’t read': () =>
      withOrg(t.ids.org, (tx) =>
        tx.execute(sql`select to_tsquery('simple', ${`${SECRET} & & x`})`),
      ),
  };

  it.each(Object.entries(statements))('names no value: %s', async (_name, statement) => {
    const error = await failure(statement);

    // What it holds before.
    expect(String(error)).toContain(SECRET);

    const wrapped = [
      error,
      new Error(`Could not save: ${String(error)}`, { cause: error }),
      new ORPCError('INTERNAL_SERVER_ERROR', { message: 'It broke', cause: error }),
      new AggregateError([error], 'Several broke'),
    ];

    const lines = wrapped.flatMap(written);
    const [line] = lines;

    expect(lines).toHaveLength(12);
    expect(lines.join('')).not.toContain('secret-name');
    expect(wrapped.map(describeError).join('')).not.toContain('secret-name');
    // It still says what broke, and where.
    expect(line).toContain('Failed query: ');
    expect(line).toContain(String.raw`\n    at `);
  });

  it('comes to an end with an error that is its own cause', () => {
    const error = new Error('round and round');

    error.cause = error;

    expect(written(error)[0]).toContain('round and round');
    expect(describeError(error)).toContain('round and round');
  });

  it('writes down a call that timed out, alone or as a cause', () => {
    // What `AbortSignal.timeout` ends a call with.
    const error = new DOMException('The operation was aborted due to timeout', 'TimeoutError');

    for (const thrown of [error, new Error('The till did not answer', { cause: error })])
      expect(written(thrown).join('')).toContain('aborted due to timeout');

    expect(JSON.parse(written(error)[0] ?? '')).toMatchObject({ err: { name: 'TimeoutError' } });
    expect(describeError(error)).toContain('aborted due to timeout');
  });

  it('keeps the constraint, the code and a job’s reason', async () => {
    const error = await failure(statements['a value twice']);

    for (const thrown of [error, new Error('Could not save', { cause: error })])
      expect(JSON.parse(written(thrown)[0] ?? '')).toMatchObject({
        err: { database: { code: '23505', constraint: 'core_tags_org_type_name_key' } },
      });

    expect(describeError(error)).toContain('core_tags_org_type_name_key');
  });
});
