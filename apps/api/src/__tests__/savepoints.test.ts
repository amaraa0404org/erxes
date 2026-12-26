import { once } from 'node:events';
import { connect, createServer } from 'node:net';
import { setTimeout as wait } from 'node:timers/promises';
import {
  closeDb,
  configureDb,
  newId,
  savepoint,
  tags,
  type Transaction,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { adminDb, testDatabaseUrl, useTestDatabase } from './db';
import { TEST_RUNTIME_ROLE } from './globalSetup';
import { useTwoOrgs } from './support';

const over = { cause: { message: 'This transaction has ended, and takes no more statements' } };

const useDatabaseAt = async (url: string) => {
  await closeDb();
  configureDb({ url, role: TEST_RUNTIME_ROLE, poolMax: 1, applicationName: 'savepoints' });
};

const seen = async (tx: Transaction) => (await tx.select().from(tags)).map(({ name }) => name);

const saved = async () => (await adminDb().select().from(tags)).map(({ name }) => name).toSorted();

/** How the work failed. */
const failureOf = (work: Promise<unknown>) =>
  work.then(
    () => new Error('it did not fail'),
    (error: Error) => error,
  );

/** Postgres behind a wire that can go silent: what is sent then never arrives. */
const silentWire = async () => {
  const { hostname, port } = new URL(testDatabaseUrl());
  const state = { silent: false };
  const { promise: swallowed, resolve: swallow } = Promise.withResolvers<void>();

  const server = createServer((near) => {
    const far = connect(Number(port), hostname);
    far.pipe(near);
    near.on('data', (data) => {
      if (state.silent) swallow();
      else far.write(data);
    });
    near.on('close', () => far.destroy());
    near.on('error', () => far.destroy());
    far.on('error', () => near.destroy());
  }).listen(0, '127.0.0.1');

  await once(server, 'listening');

  const address = server.address();

  if (!address || typeof address === 'string') throw new Error('not listening on a port');

  const url = new URL(testDatabaseUrl());

  url.hostname = '127.0.0.1';
  url.port = String(address.port);

  return {
    url: url.toString(),
    goSilent: () => {
      state.silent = true;
    },
    swallowed,
    stop: () => server.close(),
  };
};

/** Work side by side in one transaction, and connections that break or go silent. */
describe('savepoints', () => {
  useTestDatabase();

  const t = useTwoOrgs();

  const row = (name: string, orgId = t.ids.org) => ({
    id: newId(),
    orgId,
    name,
    type: 'customer' as const,
  });

  const add = (tx: Transaction, name: string) => tx.insert(tags).values(row(name));

  beforeEach(() => adminDb().delete(tags));

  describe('side by side', () => {
    it('keeps what one wrote when the other fails', async () => {
      const told = await withOrg(t.ids.org, () =>
        Promise.allSettled([
          savepoint(async (tx) => {
            await add(tx, 'kept');
            await wait(30);
          }),
          savepoint(async (tx) => {
            await add(tx, 'taken back');
            throw new Error('refused');
          }),
          savepoint((tx) => add(tx, 'kept too')),
        ]),
      );

      expect(told.map(({ status }) => status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
      expect(await saved()).toEqual(['kept', 'kept too']);
    });

    it("keeps a statement of the transaction beside one that fails, and doesn't mix them", async () => {
      await withOrg(t.ids.org, async (tx) => {
        const failing = savepoint(async (inner) => {
          await add(inner, 'taken back');
          await wait(30);
          throw new Error('refused');
        });

        await Promise.all([
          expect(failing).rejects.toThrow('refused'),
          wait(10).then(() => add(tx, 'kept')),
        ]);
      });

      expect(await saved()).toEqual(['kept']);
    });

    it('shows each organisation its own rows inside system work, and the system all', async () => {
      await adminDb()
        .insert(tags)
        .values([row('ours'), row('theirs', t.ids.otherOrg)]);

      const answers = await withSystem('test', (tx) =>
        Promise.all([
          withOrg(t.ids.org, async (inner) => {
            await wait(20);

            return seen(inner);
          }),
          withOrg(t.ids.otherOrg, seen),
          wait(10).then(async () => (await seen(tx)).toSorted()),
        ]),
      );

      expect(answers).toEqual([['ours'], ['theirs'], ['ours', 'theirs']]);
    });
  });

  describe("work that uses its transaction's own `tx`", () => {
    it('belongs to the savepoint it runs in, and never waits for it', async () => {
      await withOrg(t.ids.org, async (tx) => {
        await savepoint(async () => {
          await add(tx, 'kept');
          await tx.transaction((inner) => add(inner, 'kept, deeper'));
        });
        await expect(
          savepoint(async () => {
            await add(tx, 'taken back');
            throw new Error('refused');
          }),
        ).rejects.toThrow('refused');
      });

      expect(await saved()).toEqual(['kept', 'kept, deeper']);
    });

    it('is refused once that savepoint has failed', async () => {
      const { promise: failed, resolve } = Promise.withResolvers<void>();
      const late: { write?: Promise<unknown> } = {};

      await withOrg(t.ids.org, async (tx) => {
        const step = savepoint(() => {
          late.write = failed.then(() => add(tx, 'too late'));

          return Promise.all([Promise.reject(new Error('the step failed')), late.write]);
        });

        await expect(step).rejects.toThrow('the step failed');
        resolve();
        await expect(late.write).rejects.toMatchObject(over);
        await add(tx, 'kept');
      });

      expect(await saved()).toEqual(['kept']);
    });
  });

  describe('one that its transaction did not wait for', () => {
    it('is taken back, and hears that it failed', async () => {
      const { promise: released, resolve: release } = Promise.withResolvers<void>();
      const { promise: wrote, resolve: hasWritten } = Promise.withResolvers<void>();
      const left: { alone?: Promise<unknown> } = {};

      await withOrg(t.ids.org, async (tx) => {
        await add(tx, 'kept');
        left.alone = savepoint(async (inner) => {
          await inner.transaction((deeper) => add(deeper, 'taken back'));
          hasWritten();
          await released;
        });
        left.alone.catch(() => null);
        await wrote;
      });
      release();

      await expect(left.alone).rejects.toThrow('This transaction has ended');
      expect(await saved()).toEqual(['kept']);
    });

    it('keeps what it wrote when it was ending already', async () => {
      const left: { ending?: Promise<unknown> } = {};

      await withOrg(t.ids.org, async () => {
        const { promise: done, resolve } = Promise.withResolvers<void>();

        left.ending = savepoint(async (inner) => {
          await add(inner, 'kept');
          // The transaction goes on in the same moment.
          resolve();
        });
        await done;
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
      });

      const told = await left.ending?.then(
        () => ['kept'],
        () => [],
      );

      expect(await saved()).toEqual(told);
    });
  });

  describe('what never comes', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    });

    afterEach(async () => {
      vi.useRealTimers();
      await useDatabaseAt(testDatabaseUrl());
    });

    it('does not wait for ever for a statement asked outside it', async () => {
      const { promise: opened, resolve: open } = Promise.withResolvers<void>();
      const { promise: asked, resolve: ask } = Promise.withResolvers<Promise<unknown>>();

      const work = withOrg(t.ids.org, async (tx) => {
        const waits = savepoint(async () => {
          open();
          await asked;
        });

        await opened;
        ask(add(tx, 'never').execute());
        await waits;
      });

      const failure = failureOf(work);

      await opened;
      await vi.advanceTimersByTimeAsync(31_000);
      expect(String((await failure).cause)).toContain(
        'Waited for a savepoint beside it, while this transaction asked Postgres nothing for 30 s',
      );
      expect(await saved()).toEqual([]);
    });

    it('waits for a line of savepoints that goes on, however long it is', async () => {
      const names = ['1', '2', '3', '4', '5', '6', '7', '8'];
      const lines = names.map((name) => ({ name, at: Promise.withResolvers<void>() }));

      const work = withOrg(t.ids.org, () =>
        Promise.all(
          lines.map(({ name, at }) =>
            savepoint(async (tx) => {
              await add(tx, name);
              at.resolve();
              await new Promise((resolve) => {
                setTimeout(resolve, 5000);
              });
            }),
          ),
        ),
      );

      for (const { at } of lines) {
        await at.promise;
        await vi.advanceTimersByTimeAsync(5000);
      }

      await work;
      expect(await saved()).toEqual(names);
    });

    it('gives up a connection that went silent, and the next call gets another', async () => {
      const wire = await silentWire();

      await useDatabaseAt(wire.url);
      await withOrg(t.ids.org, seen);
      wire.goSilent();

      const failure = failureOf(withOrg(t.ids.org, (tx) => add(tx, 'never')));

      await wire.swallowed;
      await vi.advanceTimersByTimeAsync(91_000);
      expect(String((await failure).cause)).toContain('Query read timeout');
      wire.stop();
      await useDatabaseAt(testDatabaseUrl());
      expect(await withOrg(t.ids.org, seen)).toEqual([]);
    });
  });

  it('says why its connection was lost between two statements', async () => {
    const work = withOrg(t.ids.org, async (tx) => {
      const { rows } = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);

      await adminDb().execute(sql`select pg_terminate_backend(${rows[0]?.pid})`);
      await wait(50);
      await add(tx, 'never');
    });

    await expect(work).rejects.toMatchObject({ cause: { code: '57P01' } });
  });
});
