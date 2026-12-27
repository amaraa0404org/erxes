import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { drizzle } from 'drizzle-orm/node-postgres';
import { type MigrationMeta, readMigrationFiles } from 'drizzle-orm/migrator';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PgBoss } from 'pg-boss';
import { connectionSettings, getPool, openPool } from './client';
import * as schema from './schema';
import type { Database, Transaction } from './types';

/**
 * The job queue's schema: pg-boss's tables (`apps/api/src/modules/jobs`).
 * They have no `org_id`; a job carries its organisation in its data.
 */
export const QUEUE_SCHEMA = 'core_queue';

/** Installs or upgrades pg-boss's schema, in its own transactions under its own advisory lock. */
const migrateQueue = async () => {
  const boss = new PgBoss({
    ...connectionSettings(),
    max: 1,
    schema: QUEUE_SCHEMA,
    supervise: false,
    schedule: false,
    registerInstance: false,
    persistQueueStats: false,
  });

  await boss.start();
  await boss.stop();
};

/** Core's own tracking table: plugins in the same database keep theirs. */
export const MIGRATIONS_TABLE = '__drizzle_migrations_core';

const migrationsTable = sql`${sql.identifier('public')}.${sql.identifier(MIGRATIONS_TABLE)}`;

/**
 * Where the SQL migrations are: next to a built bundle (`dist/drizzle`,
 * copied by the API build), or this package's `drizzle/`.
 */
export const migrationsFolder = (): string => {
  const here = import.meta.dirname;
  const candidates = [resolve(here, 'drizzle'), resolve(here, '..', 'drizzle')];

  const found = candidates.find((candidate) =>
    existsSync(join(candidate, 'meta', '_journal.json')),
  );

  if (!found) {
    throw new Error(`No migrations found (looked in ${candidates.join(', ')})`);
  }

  return resolve(found);
};

/**
 * After migrating: nobody gets rights on core's tables by default. Core's
 * runtime role is granted explicitly (`core_grant_runtime`); PUBLIC and
 * Supabase's web API roles (`anon`, `authenticated`), which Supabase grants
 * every new table to, get nothing — plugin roles reach core only through the
 * functions meant for them.
 */
const LOCK_DOWN = `
DO $lock$
DECLARE
  t text;
  r text;
BEGIN
  FOR t IN SELECT format('%I.%I', schemaname, tablename) FROM pg_tables WHERE schemaname = 'public' AND tablename LIKE 'core\\_%' LOOP
    EXECUTE format('REVOKE ALL ON %s FROM PUBLIC', t);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
        EXECUTE format('REVOKE ALL ON %s FROM %I', t, r);
      END IF;
    END LOOP;
  END LOOP;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION core_publish_event, core_record_audit, core_live_signal, core_live_topic, core_live_person FROM %I', r);
    END IF;
  END LOOP;
END $lock$;
`;

/**
 * Under row level security Postgres checks the policies before a query's own conditions,
 * unless their functions are LEAKPROOF, so no index can serve `lower(email) = …`, `LIKE`,
 * `ILIKE` or a full-text `tsvector @@ tsquery`: an email lookup, the search box, a "contains"
 * filter and a plugin's word search over a stored tsvector read every row of the organisation.
 * These functions reveal nothing but their result (a malformed pattern's error depends on the
 * pattern alone; a tsquery is parsed before it meets a row).
 */
export const LEAKPROOF_FUNCTIONS = [
  'lower(text)',
  'textlike(text,text)',
  'texticlike(text,text)',
  'ts_match_vq(tsvector,tsquery)',
];

const leakproofList = `ARRAY[${LEAKPROOF_FUNCTIONS.map((fn) => `'${fn}'`).join(', ')}]::regprocedure[]`;

/**
 * Marks `LEAKPROOF_FUNCTIONS` on every run, since a restore or a major upgrade resets
 * built-in functions. Only a superuser may; a host without one keeps them as they are
 * (`blockedIndexFunctions` names them).
 */
const MARK_LEAKPROOF = `
DO $leak$
DECLARE
  f regprocedure;
BEGIN
  IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) THEN
    RETURN;
  END IF;
  FOREACH f IN ARRAY ${leakproofList} LOOP
    IF NOT (SELECT proleakproof FROM pg_proc WHERE oid = f) THEN
      EXECUTE format('ALTER FUNCTION %s LEAKPROOF', f);
    END IF;
  END LOOP;
END $leak$;
`;

/**
 * Puts the triggers that hold a closed organisation's jobs back on pg-boss's job table, in case the
 * upgrade before this built it anew (drizzle/0234_closed_means_stopped.sql).
 */
const GUARD_QUEUE = `
DO $guard$
BEGIN
  IF to_regprocedure('public.core_guard_queue()') IS NOT NULL THEN
    PERFORM public.core_guard_queue();
  END IF;
END $guard$;
`;

/** The `LEAKPROOF_FUNCTIONS` this server has not marked: searches on them can't use an index. */
export const blockedIndexFunctions = async (): Promise<string[]> => {
  const { rows } = await drizzle(getPool()).execute<{ fn: string }>(
    sql.raw(
      `SELECT f::text AS fn FROM unnest(${leakproofList}) f JOIN pg_proc p ON p.oid = f WHERE NOT p.proleakproof`,
    ),
  );

  return rows.map((row) => row.fn);
};

/** drizzle-kit's `meta/_journal.json`: the migrations in the order they apply. */
export const Journal = z.object({
  entries: z.array(z.object({ tag: z.string(), when: z.number() })),
});

export type MigrationSteps = Record<string, (tx: Transaction) => Promise<void>>;

interface Applied extends Record<string, unknown> {
  hash: string;
  created_at: number;
}

/**
 * The migrations a database has not run, in the journal's order. It knows them by their file's
 * hash, not by their time: where two branches met, a database of either branch has run migrations
 * that come later in the journal than ones it lacks. Files with the same text (empty ones with a
 * code step) count as often as they ran. A hash no file has, at the time of a file, is that file
 * before somebody edited it: it ran.
 */
const pendingMigrations = <T extends Pick<MigrationMeta, 'hash' | 'folderMillis'>>(
  migrations: T[],
  applied: Applied[],
) => {
  const known = new Set(migrations.map(({ hash }) => hash));

  const edited = new Set(
    applied.filter(({ hash }) => !known.has(hash)).map(({ created_at }) => created_at),
  );

  return migrations.filter(({ hash, folderMillis }, index) => {
    const ran = applied.filter((row) => row.hash === hash).length;
    const before = migrations.slice(0, index).filter((other) => other.hash === hash).length;

    return ran <= before && !edited.has(folderMillis);
  });
};

/**
 * Runs `work` on a connection that waits for an answer as long as it takes: a migration file goes
 * out as one text, and Postgres gives each of its statements the time limit, not all together.
 */
const onPatientConnection = async <T>(work: (database: Database) => Promise<T>) => {
  const pool = openPool({ max: 1, query_timeout: undefined });

  try {
    return await work(drizzle(pool, { schema, casing: 'snake_case' }));
  } finally {
    await pool.end();
  }
};

/**
 * Applies pending migrations and returns their tags. pg-boss's schema comes
 * first, so a migration can move rows into its tables. Marks
 * `LEAKPROOF_FUNCTIONS` on every run.
 *
 * One transaction under a transaction-scoped advisory lock: safe with several
 * replicas starting at once and through transaction poolers (PgBouncer,
 * Supavisor), because COMMIT/ROLLBACK always releases the lock. Drizzle's own
 * `migrate()` is not used: it opens its own transaction. Bookkeeping matches
 * Drizzle's (hash + timestamp), so drizzle-kit keeps working.
 */
export const runMigrations = async (
  steps: MigrationSteps,
  folder = migrationsFolder(),
): Promise<string[]> => {
  const { entries } = Journal.parse(
    JSON.parse(readFileSync(join(folder, 'meta', '_journal.json'), 'utf8')),
  );

  const migrations = readMigrationFiles({ migrationsFolder: folder }).map((migration, index) => ({
    ...migration,
    tag: entries[index]?.tag ?? String(migration.folderMillis),
  }));

  await migrateQueue();

  const migrate = async (tx: Transaction) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('core:migrate'))`);
    await tx.execute(sql`
      CREATE TABLE IF NOT EXISTS ${migrationsTable} (
        id SERIAL PRIMARY KEY,
        hash text NOT NULL,
        created_at bigint
      )
    `);

    const { rows } = await tx.execute<Applied>(
      sql`SELECT hash, created_at FROM ${migrationsTable}`,
    );

    const pending = pendingMigrations(migrations, rows);

    await tx.execute(sql.raw(MARK_LEAKPROOF));
    await tx.execute(sql.raw(GUARD_QUEUE));

    if (!pending.length) return [];

    // One parameterless string runs as a simple query: every statement in order, in this
    // transaction. A newline before each `;` ends a trailing `--` comment first.
    await pending.reduce<Promise<void>>(async (previous, { sql: statements, tag }) => {
      await previous;

      const script = statements.filter((statement) => statement.trim()).join('\n;\n');

      if (script) await tx.execute(sql.raw(script));

      await steps[tag]?.(tx);
    }, Promise.resolve());

    await tx.execute(
      sql`INSERT INTO ${migrationsTable} (hash, created_at) VALUES ${sql.join(
        pending.map(({ hash, folderMillis }) => sql`(${hash}, ${folderMillis})`),
        sql`, `,
      )}`,
    );
    await tx.execute(sql.raw(LOCK_DOWN));

    return pending.map(({ tag }) => tag);
  };

  return onPatientConnection((database) => database.transaction(migrate));
};
