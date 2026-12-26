import { closeDb, configureDb, rootDb, runMigrations } from '@erxes/core-db';
import { sql } from 'drizzle-orm';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { adminDb, testDatabaseUrl, useTestDatabase } from './db';

/** Three statements, together longer than one may take. */
const STATEMENTS = Array.from({ length: 3 }, () => 'select pg_sleep(0.4)');

/** A folder with one migration of them, newer than core's own. */
const slowMigration = () => {
  const folder = mkdtempSync(join(tmpdir(), 'migration-wait-'));

  mkdirSync(join(folder, 'meta'));
  writeFileSync(join(folder, '9999_slow.sql'), STATEMENTS.join(';--> statement-breakpoint\n'));
  writeFileSync(
    join(folder, 'meta', '_journal.json'),
    JSON.stringify({
      version: '7',
      dialect: 'postgresql',
      entries: [{ idx: 0, version: '7', when: 4e12, tag: '9999_slow', breakpoints: true }],
    }),
  );

  return folder;
};

const isRunning = async () => {
  const { rows } = await adminDb().execute(
    sql`select 1 from pg_stat_activity where state = 'active' and query like 'select pg_sleep%'
      and datname = current_database()`,
  );

  return rows.length > 0;
};

/** Lets two minutes pass for core while Postgres works on the statements of `work`. */
const whileItRuns = async <T>(work: Promise<T>) => {
  const told = work.catch(() => 'given up');

  while (!(await isRunning())) await wait(10);

  await vi.advanceTimersByTimeAsync(120_000);

  return told;
};

describe('a text of several statements', () => {
  useTestDatabase();

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await closeDb();
    configureDb({ url: testDatabaseUrl(), statementTimeoutMs: 1000 });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('is waited for to its end in a migration', async () => {
    const folder = slowMigration();

    await expect(whileItRuns(runMigrations({}, folder))).resolves.toEqual(['9999_slow']);
    rmSync(folder, { recursive: true });
  });

  it('is given up in a request once no answer can be on its way', async () => {
    const text = sql.raw(STATEMENTS.join(';\n'));

    await expect(whileItRuns(rootDb().execute(text))).resolves.toBe('given up');
  });
});
