import {
  closeDb,
  configureDb,
  customers,
  endRequestPool,
  holdRequestPool,
  ownConnections,
  perRequest,
  rootDb,
  type Transaction,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { afterAnswer } from '~/lib/afterAnswer';
import { bindings, setBindings } from '~/lib/platform';
import { adminDb, testDatabaseUrl, useTestDatabase } from './db';
import { RUNTIME_PASSWORD, TEST_RUNTIME_ROLE } from './globalSetup';
import { useTwoOrgs } from './support';

/** The test's database as Hyperdrive reaches it: `login` is all it knows of roles. */
const through = (login: string, password: string, applicationName: string) => {
  const url = new URL(testDatabaseUrl());

  url.username = login;
  url.password = password;

  return { url: url.href, hyperdrive: true, applicationName };
};

const asRuntime = (applicationName: string) =>
  through(TEST_RUNTIME_ROLE, RUNTIME_PASSWORD, applicationName);

/** Which connection a query of the organisation's ran on, and what it saw. */
const look = (orgId: string) =>
  withOrg(orgId, async (tx) => {
    const { rows } = await tx.execute<{ pid: number; limit: string }>(
      sql`select pg_backend_pid() as pid, current_setting('statement_timeout') as limit`,
    );

    const seen = await tx.select({ name: customers.firstName }).from(customers);

    return { pid: rows[0]?.pid ?? 0, limit: rows[0]?.limit, names: seen.map(({ name }) => name) };
  });

/** A request that asks twenty things at once. */
const lookOften = (orgId: string, name: string) =>
  perRequest(async () => {
    const looks = await Promise.all(Array.from({ length: 20 }, () => look(orgId)));

    await endRequestPool();

    return looks;
  }, asRuntime(name));

const connections = async (applicationName: string) => {
  const { rows } = await adminDb().execute<{ count: number }>(sql`
    select count(*)::int as count from pg_stat_activity
    where datname = current_database() and application_name = ${applicationName}
  `);

  return rows[0]?.count;
};

/** The name of the connection a transaction runs on. */
const nameOf = (tx: Transaction) =>
  tx.execute<{ name: string }>(sql`select current_setting('application_name') as name`);

/** What one Worker's request does with the database, and what it leaves behind. */
describe('the connections of a request', () => {
  useTestDatabase();

  const t = useTwoOrgs();

  it('are its own, also while another organisation’s request runs', async () => {
    await t
      .client({ user: t.ids.owner, org: t.ids.org })
      .customers.create({ firstName: 'Acme only' });
    await t
      .client({ user: t.ids.otherOwner, org: t.ids.otherOrg })
      .customers.create({ firstName: 'Globex only' });

    const [acme, globex] = await Promise.all([
      lookOften(t.ids.org, 'request-acme'),
      lookOften(t.ids.otherOrg, 'request-globex'),
    ]);

    const pids = (looks: typeof acme) => new Set(looks.map(({ pid }) => pid));

    expect(acme.every(({ names }) => names.join() === 'Acme only')).toBe(true);
    expect(globex.every(({ names }) => names.join() === 'Globex only')).toBe(true);
    expect(new Set([...pids(acme), ...pids(globex)]).size).toBe(
      pids(acme).size + pids(globex).size,
    );
    expect(Math.max(pids(acme).size, pids(globex).size)).toBeLessThanOrEqual(5);
  });

  it('end with it, and work after its answer opens new ones', async () => {
    await perRequest(async () => {
      await look(t.ids.org);
      expect(await connections('request-ends')).toBe(1);
      await endRequestPool();
      await vi.waitFor(async () => expect(await connections('request-ends')).toBe(0));
      await expect(look(t.ids.org)).resolves.toMatchObject({ limit: '15s' });
      await endRequestPool();
    }, asRuntime('request-ends'));
  });

  it('go past the pooler for a statement that may take minutes, and end after it', async () => {
    const direct = {
      url: testDatabaseUrl(),
      role: TEST_RUNTIME_ROLE,
      applicationName: 'request-direct',
      poolMax: 1,
    };

    await perRequest(
      async () => {
        const [short, long] = [
          await withSystem('test', nameOf),
          await withSystem('test', nameOf, { statementMs: 120_000 }),
        ];

        expect([short.rows[0]?.name, long.rows[0]?.name]).toEqual([
          'request-pooled',
          'request-direct',
        ]);
        await vi.waitFor(async () => expect(await connections('request-direct')).toBe(0));
        await endRequestPool();
      },
      { ...asRuntime('request-pooled'), direct },
    );
  });

  it('may break without breaking the request beside it', async () => {
    const isBroken = Promise.withResolvers<void>();

    const breaks = perRequest(
      () =>
        withOrg(t.ids.org, async (tx) => {
          const { rows } = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);

          await adminDb().execute(sql`select pg_terminate_backend(${rows[0]?.pid})`);
          await tx.execute(sql`select 1`);
        }).finally(isBroken.resolve),
      asRuntime('request-breaks'),
    );

    const beside = perRequest(async () => {
      const before = await look(t.ids.otherOrg);

      await isBroken.promise;

      const after = await look(t.ids.otherOrg);

      await endRequestPool();

      return [before.pid, after.pid];
    }, asRuntime('request-beside'));

    await expect(breaks).rejects.toThrow('Failed query');

    const [before, after] = await beside;

    expect(after).toBe(before);
  });

  it('keep nothing of a request’s settings, as a transaction pooler passes them on', async () => {
    await perRequest(async () => {
      await expect(look(t.ids.org)).resolves.toMatchObject({ limit: '15s' });

      const { rows } = await rootDb().execute<{ limit: string; org: string | null }>(
        sql`select current_setting('statement_timeout') as limit, current_setting('app.org_id', true) as org`,
      );

      expect(rows[0]?.limit).toBe('0');
      expect(rows[0]?.org ?? '').toBe('');
      await endRequestPool();
    }, asRuntime('request-settings'));
  });

  it('are refused as a login that bypasses row level security', async () => {
    const owner = new URL(testDatabaseUrl());
    const options = through(owner.username, owner.password, 'request-owner');

    await perRequest(async () => {
      await expect(look(t.ids.org)).rejects.toThrow('bypasses row level security');
      await endRequestPool();
    }, options);
  });

  it('are the process’s outside a request, one pool for all', async () => {
    const [first, second] = [await look(t.ids.org), await look(t.ids.otherOrg)];

    expect(second.pid).toBe(first.pid);
  });

  it('are made anew when a server starts again in the same process', async () => {
    const before = await look(t.ids.org);

    await closeDb();
    configureDb({ url: testDatabaseUrl(), role: TEST_RUNTIME_ROLE, poolMax: 5 });
    expect((await look(t.ids.org)).pid).not.toBe(before.pid);
  });
});

/** What several servers in one process do, each with connections of its own. */
describe('the connections of a server beside others', () => {
  useTestDatabase();

  const t = useTwoOrgs();

  it('are shared by all it runs, and end once nothing holds them', async () => {
    const one = ownConnections(asRuntime('server-one'));
    const other = ownConnections(asRuntime('server-other'));
    const holding = await one.run(async () => ({ letGo: holdRequestPool() }));
    const later = Promise.withResolvers<number>();

    const [first, beside] = await Promise.all([
      one.run(async () => {
        const seen = await look(t.ids.org);

        // A timer it leaves behind is still its own.
        setTimeout(() => {
          look(t.ids.org).then(({ pid }) => later.resolve(pid), later.reject);
        }, 50);

        return seen;
      }),
      other.run(() => look(t.ids.otherOrg)),
    ]);

    expect(await later.promise).toBe(first.pid);
    expect(beside.pid).not.toBe(first.pid);
    await vi.waitFor(async () => expect(await connections('server-other')).toBe(0));
    expect(await connections('server-one')).toBe(1);

    await holding.letGo();
    await vi.waitFor(async () => expect(await connections('server-one')).toBe(0));

    // To let go again takes nothing from whoever holds them now.
    const next = await one.run(async () => ({ letGo: holdRequestPool() }));

    await holding.letGo();
    await one.run(() => look(t.ids.org));
    expect(await connections('server-one')).toBe(1);
    await next.letGo();
    await vi.waitFor(async () => expect(await connections('server-one')).toBe(0));
    // The next one opens new ones.
    await expect(one.run(() => look(t.ids.org))).resolves.toMatchObject({ limit: '15s' });
    await vi.waitFor(async () => expect(await connections('server-one')).toBe(0));
  });
});

/** What a request leaves for after its answer, on the connections it has. */
describe('work after the answer', () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const own = bindings();

  /** What Cloudflare was told to keep the Worker for. */
  let kept: Promise<unknown>[] = [];

  /** A request of the name, with the function that closes its answer. */
  const request = (name: string, answer: (close: () => Promise<void>) => Promise<void>) => {
    kept = [];
    setBindings({ ...own, waitUntil: (work) => kept.push(work) });

    return perRequest(() => answer(holdRequestPool()), asRuntime(name));
  };

  afterEach(() => setBindings(own));

  it('goes on with the request’s connection and ends it', async () => {
    const isClosed = Promise.withResolvers<void>();
    const pids: number[] = [];

    await request('after-close', async (close) => {
      pids.push((await look(t.ids.org)).pid);
      afterAnswer(isClosed.promise.then(async () => pids.push((await look(t.ids.org)).pid)));
      await close();
    });

    expect(await connections('after-close')).toBe(1);
    isClosed.resolve();
    await Promise.all(kept);

    expect(pids).toHaveLength(2);
    expect(pids[1]).toBe(pids[0]);
    await vi.waitFor(async () => expect(await connections('after-close')).toBe(0));
  });

  it('ends the connections it opens when it begins after everything else', async () => {
    await request('after-all', async (close) => {
      await look(t.ids.org);
      await close();
      await vi.waitFor(async () => expect(await connections('after-all')).toBe(0));
      afterAnswer(look(t.ids.org));
      expect(kept).toHaveLength(1);
    });

    await Promise.all(kept);
    await vi.waitFor(async () => expect(await connections('after-all')).toBe(0));
  });

  it('that fails lets go of them too', async () => {
    await request('after-failure', async (close) => {
      await look(t.ids.org);
      afterAnswer(look(t.ids.org).then(() => Promise.reject(new Error('it failed'))));
      await close();
    });

    await expect(Promise.all(kept)).rejects.toThrow('it failed');
    await vi.waitFor(async () => expect(await connections('after-failure')).toBe(0));
  });

  it('leaves the connections to an answer that is still being sent', async () => {
    await request('answer-open', async (close) => {
      const { pid } = await look(t.ids.org);

      afterAnswer(look(t.ids.org));
      await Promise.all(kept);
      expect((await look(t.ids.org)).pid).toBe(pid);
      await close();
    });

    await vi.waitFor(async () => expect(await connections('answer-open')).toBe(0));
  });
});
