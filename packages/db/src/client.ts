import type { Duplex } from 'node:stream';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, types } from 'pg';
import { perHost } from './host';
import * as schema from './schema';
import { openScope } from './scope';
import type { Database, Db } from './types';

// Counts and BIGINT columns fit JS numbers for core data.
types.setTypeParser(types.builtins.INT8, (value: string) => Number(value));

export interface DbOptions {
  url: string;
  /** TLS to Postgres. The server's certificate is verified (against `sslCa` when given). */
  ssl?: boolean;
  /** CA certificate(s), PEM (e.g. Supabase's or RDS's root CA). */
  sslCa?: string;
  /** Development only: TLS without verifying the certificate. */
  sslInsecure?: boolean;
  /**
   * A role to act as on every connection (`SET ROLE`), e.g. the runtime role
   * when the login is the owner. Only with session connections (direct
   * Postgres, a session pooler): a transaction pooler would not keep it.
   */
  role?: string;
  /**
   * What `withSystem` acts as; `erxes_core_system` unless given. The sign-in server's own role
   * (`pnpm db:sign-in-role`) reaches people's accounts and nothing else.
   */
  systemRole?: string;
  /** Makes each connection's socket, where Postgres isn't reached at the address in `url`. */
  stream?: () => Duplex;
  poolMax?: number;
  statementTimeoutMs?: number;
  applicationName?: string;
  /** An idle pooled connection broke (the pool drops it). Default: a process warning. */
  onIdleError?: (error: Error) => void;
}

/** pg's TLS options: verified unless explicitly insecure. */
export const sslOptions = (value: Pick<DbOptions, 'ssl' | 'sslCa' | 'sslInsecure'>) =>
  value.ssl
    ? { rejectUnauthorized: !value.sslInsecure, ...(value.sslCa ? { ca: value.sslCa } : {}) }
    : undefined;

const options = perHost((): DbOptions | null => null);

/** Called once at startup (and by tests) before `db()` is used. */
export const configureDb = (next: DbOptions) => {
  options.set(next);
};

const DEFAULT_SYSTEM_ROLE = 'erxes_core_system';

const checkedRole = (role: string) => {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(role)) throw new Error(`invalid role name: ${role}`);

  return role;
};

/** The role system work acts as, as an SQL identifier. */
export const systemRole = () => checkedRole(options.get()?.systemRole ?? DEFAULT_SYSTEM_ROLE);

const configured = () => {
  const current = options.get();

  if (!current) throw new Error('configureDb() must run before the database is used');

  return current;
};

/**
 * How to connect, for core's pool and the job queue's (`QUEUE_SCHEMA`): the
 * same server, TLS and role.
 */
export const connectionSettings = () => {
  const { url, role, stream, applicationName, ...tls } = configured();

  return {
    connectionString: url,
    application_name: applicationName ?? 'erxes-core',
    ssl: sslOptions(tls),
    ...(stream ? { stream } : {}),
    // Set when the connection starts: a role that can't be taken refuses the
    // connection instead of leaving it acting as the login (which may bypass RLS).
    ...(role ? { options: `-c role=${checkedRole(role)}` } : {}),
  };
};

const openPool = () => {
  const { poolMax, statementTimeoutMs, onIdleError } = configured();

  const pool = new Pool({
    ...connectionSettings(),
    // Statements go out as they are asked for, in order, without waiting for the answers before them.
    pipeline: true,
    max: poolMax ?? 10,
    idleTimeoutMillis: 30_000,
    // With every connection taken, a call fails instead of waiting for ever.
    connectionTimeoutMillis: 15_000,
    statement_timeout: statementTimeoutMs ?? 15_000,
  });

  // The statements a connection was running say it broke; unheard, the same error would end the process.
  pool.on('connect', (client) => client.on('error', () => undefined));

  pool.on('error', (error) => {
    if (onIdleError) onIdleError(error);
    else process.emitWarning(`idle postgres connection error: ${error.message}`);
  });

  return pool;
};

const connected = perHost((): { pool: Pool; database: Database } | null => null);

const connection = () => {
  const open = connected.get();

  if (open) return open;

  const pool = openPool();
  const next = { pool, database: drizzle(pool, { schema, casing: 'snake_case' }) };

  connected.set(next);

  return next;
};

export const getPool = (): Pool => connection().pool;

/** The pool itself, outside any tenant scope (scopes and migrations use it). */
export const rootDb = (): Database => connection().database;

/**
 * The database for the current tenant scope: inside `withOrg` / `withSystem`
 * (see `./tenant`), that scope's transaction; outside, the pool — where row
 * level security lets nothing through, so a query that forgot its scope
 * fails closed.
 */
export const db = (): Db => openScope()?.tx ?? rootDb();

export const closeDb = async () => {
  const current = connected.get();

  connected.clear();
  await current?.pool.end();
};
