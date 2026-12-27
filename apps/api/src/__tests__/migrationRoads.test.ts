import { closeDb, configureDb, Journal, migrationsFolder, runMigrations } from '@erxes/core-db';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { randomToken } from '~/lib/crypto';
import { MIGRATION_STEPS } from '~/lib/migrateDb';
import { admin, databaseUrl, dropDatabase, testServerUrl } from './globalSetup';
import { changes, fill, folderOf, rowsOf, schemaOf } from './migrationRoads.fixture';

const tags = Journal.parse(
  JSON.parse(readFileSync(join(migrationsFolder(), 'meta/_journal.json'), 'utf8')),
).entries.map(({ tag }) => tag);

const migrate = async (url: string, folder?: string) => {
  configureDb({ url, applicationName: 'erxes-core-test-migrate' });

  try {
    return await runMigrations(MIGRATION_STEPS, folder);
  } finally {
    await closeDb();
  }
};

/**
 * Two branches added migrations after 0216 and met: 0217 to 0239 are one's, 0240 to 0245 the
 * other's. A database of either has to end as a new one does.
 */
describe('a database of either branch', { timeout: 120_000 }, () => {
  const names: string[] = [];
  const pools: Pool[] = [];

  const newDatabase = async () => {
    const name = `core_test_road_${randomToken(4, 'hex')}`;
    const url = databaseUrl(testServerUrl(), name);

    await admin(testServerUrl(), `CREATE DATABASE ${name}`);
    names.push(name);

    const pool = new Pool({ connectionString: url, max: 1 });

    pools.push(pool);

    return { url, database: drizzle({ client: pool }) };
  };

  let fresh: string[] = [];

  beforeAll(async () => {
    const { url, database } = await newDatabase();

    await migrate(url);
    fresh = await schemaOf(database);
  });

  afterAll(async () => {
    for (const pool of pools) await pool.end();

    for (const name of names) await dropDatabase(testServerUrl(), name);
  });

  /** A filled database of the branch before and after the migrations it lacks. */
  const goOn = async (branch: 'ours' | 'theirs') => {
    const { url, database } = await newDatabase();
    const folder = folderOf(branch);

    const first = await migrate(url, folder);

    await rm(folder, { recursive: true });
    await fill(database, branch);

    const before = await rowsOf(database);
    const ran = await migrate(url);
    const after = await rowsOf(database);

    return { url, database, first, ran, before, after };
  };

  it('of ours runs what the other added, and changes no row but the group of jobs that wait', async () => {
    const { url, database, first, ran, before, after } = await goOn('ours');

    expect([first.at(-1), ran]).toEqual(['0239_server_rules', tags.slice(240)]);
    expect(await schemaOf(database)).toEqual(fresh);
    expect(before.size).toBeGreaterThan(20);

    const jobs = [...before.keys()].filter((key) => key.startsWith('core_queue.job_common'));

    expect(jobs).toHaveLength(2);
    expect(changes(before, after)).toEqual(
      Object.fromEntries(jobs.map((key) => [`${key}.group_id`, 'hr'])),
    );
    expect(await migrate(url)).toEqual([]);
  });

  it('of the other runs ours, which come before its last, and changes what they say', async () => {
    const { url, database, first, ran, before, after } = await goOn('theirs');

    expect([first.at(-1), ran]).toEqual([
      '0245_plugin_job_group',
      [...tags.slice(217, 240), ...tags.slice(246)],
    ]);
    expect(await schemaOf(database)).toEqual(fresh);

    const changed = changes(before, after);
    const held = [...before].find(([, row]) => JSON.stringify(row.data)?.includes('"shut"'))?.[0];

    expect(changed).toEqual({
      // 0219: billing keeps its customer, and a plan nobody fetched has no time.
      'core_entitlements acme.stripe_customer_id': 'no column',
      'core_entitlements shut.stripe_customer_id': 'no column',
      'core_entitlements shut.fetched_at': null,
      // 0234: a closed workspace's jobs wait for it.
      [`${held}.blocked`]: true,
      [`${held}.keep_until`]: after.get(held ?? '')?.keep_until,
    });

    const { rows } = await database.execute(sql`select * from core_extension_values`);

    expect(rows).toMatchObject([{ key: 'stripe-customer:acme', value: 'cus_acme' }]);
    expect(await migrate(url)).toEqual([]);
  });
});
