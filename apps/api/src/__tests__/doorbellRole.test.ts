import { sql } from 'drizzle-orm';
import { PgBoss } from 'pg-boss';
import { describe, expect, it, vi } from 'vite-plus/test';
import { QUEUE_SETTINGS } from '~/modules/jobs/queues';
import { queueOf, refuseBypassingRole } from '~/worker/doorbell/postgres';
import { adminDb, testDatabaseUrl, useTestDatabase } from './db';
import { TEST_RUNTIME_ROLE } from './globalSetup';
import { useTwoOrgs } from './support';
import { useWorkers } from './workers';

const rowsOf = async (query: ReturnType<typeof sql>) => (await adminDb().execute(query)).rows;

const connect = () => {
  throw new Error('it connected');
};

/** Asks as the tests' login, or as `role`. */
const asRole = async (role?: string) => {
  const boss = new PgBoss({
    connectionString: testDatabaseUrl(),
    ...(role ? { options: `-c role=${role}` } : {}),
    ...QUEUE_SETTINGS,
    supervise: false,
    schedule: false,
  });

  await boss.start();

  try {
    await refuseBypassingRole(boss);
  } finally {
    await boss.stop({ graceful: false });
  }
};

/** The tests' login is a superuser, which row level security doesn't hold back. */
describe('a doorbell that logs in as a role that sees every row', { timeout: 60_000 }, () => {
  useTestDatabase();

  const { doorbell } = useWorkers(useTwoOrgs(), { doorbellVars: { DATA_ROLE: '' } });

  it('claims nothing, says so, and closes its connections', async () => {
    expect(await doorbell()).toMatchObject({ running: false, jobs: null });
    expect(await rowsOf(sql`select name from core_queue.queue where name like 'test.%'`)).toEqual(
      [],
    );

    await vi.waitFor(
      async () =>
        expect(
          await rowsOf(sql`
            select pid from pg_stat_activity
            where datname = current_database() and application_name = 'erxes-doorbell'
          `),
        ).toEqual([]),
      { timeout: 10_000 },
    );
  });

  it('is told why, and the runtime role is let through', async () => {
    await expect(asRole()).rejects.toThrow('bypasses row level security');
    await expect(asRole(TEST_RUNTIME_ROLE)).resolves.toBeUndefined();
  });

  it('is never given a role that would set other options too', () => {
    const given = { DATA_URL: testDatabaseUrl(), DATA_ROLE: 'one -c search_path=x' };

    expect(() => queueOf({ POSTGRES: { connect }, ...given })).toThrow('invalid role name');
  });
});
