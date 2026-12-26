import {
  getPool,
  newId,
  readInOrg,
  savepoint,
  tags,
  type Transaction,
  withOrg,
  withStorage,
  withSystem,
} from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vite-plus/test';
import { adminDb, useTestDatabase } from './db';
import { useTwoOrgs } from './support';

const broken = sql`select 1 / 0`;
const divided = { cause: { code: '22012' } };

/** Postgres takes no such text, so the scope can't be set. */
const NO_ORG = '\0';
const notText = { cause: { code: '22021' } };

const sleep = sql`select pg_sleep(20)`;
const asleep = sql`select pid from pg_stat_activity where datname = current_database() and query = 'select pg_sleep(20)'`;

const addTag = (orgId: string) => ({
  id: newId(),
  orgId,
  name: newId(),
  type: 'customer' as const,
});

/** Its message is the cause: drizzle's own names the statement. */
const over = { cause: { message: 'This transaction has ended, and takes no more statements' } };

/** Reads as a level Postgres doesn't know: the start is refused, and nothing else. */
const unknownLevel = Object.assign('read committed' as const, { toString: () => 'unknown' });

/** Two branches of one `Promise.all`: one fails at once, the other writes when `late.write` is called. */
const twoBranches = () => {
  const { promise: called, resolve: write } = Promise.withResolvers<void>();
  const late: { write: () => void; written: Promise<unknown> } = { write, written: called };

  const branches = (
    work: (add: (tx: Transaction, orgId: string) => Promise<unknown>) => Promise<unknown>,
  ) => {
    late.written = work(async (tx, orgId) => {
      await called;

      return tx.insert(tags).values(addTag(orgId));
    });

    return Promise.all([Promise.reject(new Error('this branch fails')), late.written]);
  };

  return { late, branches };
};

const stored = async (id: string) =>
  (await adminDb().select().from(tags).where(eq(tags.id, id))).length;

/** What every connection the pool holds still has set: nothing, after any call. */
const leftOver = async () => {
  const clients = await Promise.all(Array.from({ length: 5 }, () => getPool().connect()));

  const rows = await Promise.all(
    clients.map(async (client) => {
      const { rows: found } = await client.query<Record<string, string>>(
        `select coalesce(current_setting('app.org_id', true), '') || coalesce(current_setting('app.account_id', true), '') as scope,
          current_user as role, session_user as login, now() = statement_timestamp() as idle`,
      );

      return found[0];
    }),
  );

  clients.forEach((client) => client.release());

  return rows;
};

const clean = async () => {
  const rows = await leftOver();

  expect(rows.map((row) => row?.scope)).toEqual(['', '', '', '', '']);
  expect(rows.map((row) => row?.idle)).toEqual([true, true, true, true, true]);
  // None still acts as the system.
  expect(new Set(rows.map((row) => row?.role)).size).toBe(1);
  expect(rows[0]?.role).not.toBe('erxes_core_system');
};

/** The tags `orgId` sees, asked for in the first statement of its transaction. */
const tagsOf = (orgId: string) =>
  withOrg(orgId, async (tx) => (await tx.select().from(tags)).map((tag) => tag.id));

const timeLimit = async (tx: Transaction) =>
  (await tx.execute(sql`select current_setting('statement_timeout') as ms`)).rows[0]?.ms;

/** The start, the scope and the work of a transaction go to Postgres together. */
describe('transactions sent in one trip', () => {
  useTestDatabase();

  const t = useTwoOrgs();

  it('shows the first statement the rows of its organisation only', async () => {
    const [mine, theirs] = [addTag(t.ids.org), addTag(t.ids.otherOrg)];

    await adminDb().insert(tags).values([mine, theirs]);

    expect(await tagsOf(t.ids.org)).toEqual([mine.id]);
    expect(await tagsOf(t.ids.otherOrg)).toEqual([theirs.id]);

    const once = await readInOrg(t.ids.org, (tx) => tx.select().from(tags));

    expect(once.map((tag) => tag.id)).toEqual([mine.id]);

    const all = await withSystem('test', async (tx) => tx.select().from(tags));

    expect(all).toHaveLength(2);
    await clean();
  });

  it('runs none of the work when the scope could not be set, and says why', async () => {
    const tag = addTag(t.ids.org);

    await expect(withOrg(NO_ORG, async (tx) => tx.insert(tags).values(tag))).rejects.toMatchObject(
      notText,
    );
    // Also when the work goes on after the refusal.
    await expect(
      withOrg(NO_ORG, async (tx) => {
        await tx
          .insert(tags)
          .values(tag)
          .catch(() => null);

        return 'done';
      }),
    ).rejects.toMatchObject(notText);
    await expect(readInOrg(NO_ORG, (tx) => tx.insert(tags).values(tag))).rejects.toMatchObject(
      notText,
    );
    expect(await stored(tag.id)).toBe(0);
    await clean();
  });

  it('takes everything back when the work fails', async () => {
    const tag = addTag(t.ids.org);

    await expect(
      withOrg(t.ids.org, async (tx) => {
        await tx.insert(tags).values(tag);
        throw new Error('changed my mind');
      }),
    ).rejects.toThrow('changed my mind');
    await expect(
      withOrg(t.ids.org, async (tx) => {
        await tx.insert(tags).values(tag);
        await tx.execute(broken);
      }),
    ).rejects.toMatchObject(divided);
    await expect(readInOrg(t.ids.org, (tx) => tx.execute(broken))).rejects.toMatchObject(divided);
    await expect(
      readInOrg(t.ids.org, () => {
        throw new Error('no such statement');
      }),
    ).rejects.toThrow('no such statement');
    expect(await stored(tag.id)).toBe(0);
    await clean();

    await withOrg(t.ids.org, async (tx) => tx.insert(tags).values(tag));
    expect(await stored(tag.id)).toBe(1);
  });

  it('says what failed to every statement that was on its way behind it', async () => {
    const told: PromiseSettledResult<unknown>[] = [];

    const work = withOrg(t.ids.org, async (tx) => {
      const behind = [tx.select().from(tags), tx.execute(sql`select 2`)];

      told.push(...(await Promise.allSettled([tx.execute(broken), ...behind])));
    });

    await expect(work).rejects.toThrow('none of it was saved');
    expect(told).toMatchObject(told.map(() => ({ status: 'rejected', reason: divided })));
    expect(told).toHaveLength(3);
  });

  it('never says that work is saved when Postgres saved none of it', async () => {
    const tag = addTag(t.ids.org);

    const swallows = async (tx: Transaction) => {
      await tx.insert(tags).values(tag);
      await tx.execute(broken).catch(() => null);

      return 'done';
    };

    const notSaved = 'A statement of this transaction failed, so none of it was saved';

    await expect(withOrg(t.ids.org, swallows)).rejects.toThrow(notSaved);
    await expect(withSystem('test', swallows)).rejects.toThrow(notSaved);
    await expect(withStorage(t.ids.org, 'test', 'read committed', swallows)).rejects.toThrow(
      notSaved,
    );
    expect(await stored(tag.id)).toBe(0);
    await clean();
  });

  it('answers each statement its own rows, however many are asked at once', async () => {
    const numbers = Array.from({ length: 50 }, (_, index) => index);

    const answers = await withOrg(t.ids.org, (tx) =>
      Promise.all(
        numbers.map(
          async (number) => (await tx.execute(sql`select ${number}::int as n`)).rows[0]?.n,
        ),
      ),
    );

    expect(answers).toEqual(numbers);
  });

  it('gives no connection back that broke', async () => {
    const broke = /terminat/;

    const sleeps = [
      withOrg(t.ids.org, async (tx) => tx.execute(sleep)),
      readInOrg(t.ids.org, (tx) => tx.execute(sleep)),
      withStorage(t.ids.org, 'test', 'read committed', async (tx) => tx.execute(sleep)),
    ];

    const said = Promise.all(
      sleeps.map((call) => call.then(String, (error: Error) => String(error.cause))),
    );

    await vi.waitFor(async () => {
      const { rows } = await adminDb().execute(asleep);

      expect(rows).toHaveLength(3);
    });
    await adminDb().execute(sql`select pg_terminate_backend(pid) from (${asleep}) as found`);

    expect(await said).toEqual(sleeps.map((): unknown => expect.stringMatching(broke)));
    await clean();
    expect(await tagsOf(t.ids.org)).toBeDefined();
  });

  it('hears of a connection that breaks before its transaction starts', async () => {
    const client = await getPool().connect();

    try {
      // Unheard, it would throw here.
      expect(client.emit('error', new Error('terminated'))).toBe(true);
    } finally {
      client.release(true);
    }
  });

  describe('work that goes on after its transaction ended', () => {
    it('is refused after the one statement of `readInOrg`', async () => {
      const { org } = t.ids;
      const seen: { late?: Promise<unknown> } = {};

      // Its connections are known, so the end goes out with the statement.
      await clean();
      await tagsOf(org);

      await readInOrg(org, (tx) => ({
        execute: () => {
          const answer = tx.select().from(tags).execute();

          seen.late = Promise.resolve().then(() => tx.execute(sql`select 1 as late`));
          seen.late.catch(() => null);

          return answer;
        },
      }));

      await expect(seen.late).rejects.toMatchObject(over);
      await clean();
    });

    it.each(['transaction', 'savepoint', 'system'] as const)('is refused: %s', async (kind) => {
      const before = (await adminDb().select().from(tags)).length;
      const { late, branches } = twoBranches();
      const { org, otherOrg } = t.ids;

      const work = {
        transaction: () => withOrg(org, (tx) => branches((add) => add(tx, org))),
        savepoint: () =>
          withOrg(org, () => branches((add) => savepoint((inner) => add(inner, org)))),
        system: () =>
          withSystem('test', () => branches((add) => withOrg(org, (inner) => add(inner, org)))),
      }[kind];

      await expect(work()).rejects.toThrow('this branch fails');

      // Its connection serves the next ones meanwhile, all of them another organisation's.
      await Promise.all(
        Array.from({ length: 5 }, () =>
          withOrg(otherOrg, async (tx) => {
            await tx.select().from(tags);
            late.write();
            await expect(late.written).rejects.toMatchObject(over);
            await tx.select().from(tags);
          }),
        ),
      );

      expect((await adminDb().select().from(tags)).length).toBe(before);
      await clean();
    });

    it('is refused after a savepoint that failed, while its transaction goes on', async () => {
      const { late, branches } = twoBranches();
      const { org } = t.ids;

      await withSystem('test', async (tx) => {
        await expect(withOrg(org, (inner) => branches((add) => add(inner, org)))).rejects.toThrow(
          'this branch fails',
        );
        late.write();
        await expect(late.written).rejects.toMatchObject(over);
        await tx.select().from(tags);
      });
      await clean();
    });
  });

  it('runs nothing that could change a thing when its start alone fails', async () => {
    await adminDb().execute(sql`create sequence started`);
    await adminDb().execute(sql`grant all on sequence started to public`);

    try {
      await expect(
        withStorage(t.ids.org, 'test', unknownLevel, async (tx) =>
          tx.execute(sql`select nextval('started')`),
        ),
      ).rejects.toMatchObject({ cause: { code: '42601' } });

      const { rows } = await adminDb().execute(sql`select is_called from started`);

      expect(rows).toEqual([{ is_called: false }]);
    } finally {
      await adminDb().execute(sql`drop sequence started`);
    }

    await clean();
  });

  it('gives long system work its own time, and only to it', async () => {
    expect(await withSystem('test', timeLimit, { statementMs: 60_000 })).toBe('1min');
    expect(await withSystem('test', timeLimit)).toBe('15s');
    await expect(
      withSystem('test', () => withSystem('longer', timeLimit, { statementMs: 60_000 })),
    ).rejects.toThrow('needs a transaction of its own');
  });

  it('never leaves the organisation a call is in', async () => {
    await expect(
      withOrg(t.ids.org, () => readInOrg(t.ids.otherOrg, (tx) => tx.select().from(tags))),
    ).rejects.toThrow('tenant scope mismatch');
  });
});
