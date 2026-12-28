import { AsyncLocalStorage } from 'node:async_hooks';
import type { Duplex } from 'node:stream';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type PoolClient, type PoolConfig, types } from 'pg';
import { checkedRole } from './databaseRole';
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
  /**
   * `url` is Cloudflare Hyperdrive's. It lends a connection to Postgres for one transaction, so
   * nothing is set for longer: `role` is left out (the login is the runtime role itself, or every
   * scope throws), and each statement waits for the one before (`openPool`).
   */
  hyperdrive?: boolean;
  /**
   * How to reach Postgres past the pooler, for a statement that takes longer than it allows
   * (`withLongConnection`): Hyperdrive ends one after 60 s.
   */
  direct?: DbOptions;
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

interface Request {
  options: DbOptions | null;
  /** Its own connections, open from its first query until nothing holds them. */
  pool: Pool | null;
  /** How much still needs them: its answer, and work that goes on after it. */
  holds: number;
}

const requests = new AsyncLocalStorage<Request>();

let processOptions: DbOptions | null = null;

const configured = () => {
  const current = requests.getStore()?.options ?? processOptions;

  if (!current) throw new Error('configureDb() must run before the database is used');

  return current;
};

const DEFAULT_SYSTEM_ROLE = 'erxes_core_system';

/** The role system work acts as, as an SQL identifier. */
export const systemRole = () => checkedRole(configured().systemRole ?? DEFAULT_SYSTEM_ROLE);

/** How long one statement may take. Every transaction sets it for itself (`transact`). */
export const statementLimit = () => configured().statementTimeoutMs ?? 15_000;

/**
 * How to connect, for core's pool and the job queue's (`QUEUE_SCHEMA`): the
 * same server, TLS and role.
 */
export const connectionSettings = () => {
  const { url, role, stream, applicationName, hyperdrive, ...tls } = configured();

  return {
    connectionString: url,
    application_name: applicationName ?? 'erxes-core',
    ssl: sslOptions(tls),
    ...(stream ? { stream } : {}),
    // Set when the connection starts: a role that can't be taken refuses the
    // connection instead of leaving it acting as the login (which may bypass RLS).
    ...(role && !hyperdrive ? { options: `-c role=${checkedRole(role)}` } : {}),
  };
};

/** Whether a connection takes statements before it has answered the ones it got (`openPool`). */
export const isPipelined = () => !configured().hyperdrive;

/**
 * How much longer than its statement may take an answer is waited for. Postgres ends a slow
 * statement itself; this ends the wait on a connection that went silent, which would never be
 * given back. A pooler in front of Postgres has 60 s of it to find the statement a connection.
 */
export const ANSWER_MS = 75_000;

/** Why a connection of the pool was lost. */
const losses = new WeakMap<PoolClient, Error>();

export const lossOf = (client: PoolClient) => losses.get(client);

/**
 * A pool of connections, with `changes` to core's settings; whoever opens it ends it. Statements go
 * out as they are asked for, in order, without waiting for the answers before them, but not through
 * Hyperdrive: Cloudflare doesn't say it takes several transactions' worth of them at once.
 */
export const openPool = (changes: PoolConfig = {}) => {
  const { poolMax, onIdleError, hyperdrive } = configured();
  const limit = statementLimit();

  const pool = new Pool({
    ...connectionSettings(),
    pipeline: isPipelined(),
    max: poolMax ?? 10,
    idleTimeoutMillis: 30_000,
    // With every connection taken, a call fails instead of waiting for ever.
    connectionTimeoutMillis: 15_000,
    ...(hyperdrive ? {} : { statement_timeout: limit }),
    query_timeout: limit + ANSWER_MS,
    ...changes,
  });

  // The first error is the reason. Unheard, it would end the process.
  pool.on('connect', (client) =>
    client.on('error', (error) => {
      if (!losses.has(client)) losses.set(client, error);
    }),
  );

  pool.on('error', (error) => {
    if (onIdleError) onIdleError(error);
    else process.emitWarning(`idle postgres connection error: ${error.message}`);
  });

  return pool;
};

/** A Worker holds six connections at once, and calls out need one. */
const MAX_PER_REQUEST = 5;

type Connected = Parameters<Pool['connect']>[0];

/**
 * The pool core queries. A Worker's request may not use a socket another request opened, so inside
 * `perRequest` it connects through a small pool of that request's own, and Hyperdrive keeps the
 * connections to Postgres. An agent's Durable Object has its own in the same way (`ownConnections`).
 * Anywhere else (Node, scripts, tests) it is one pool, open until `closeDb`.
 */
class RequestPool extends Pool {
  private shared: Pool | null = null;

  private own() {
    const request = requests.getStore();

    if (!request) return (this.shared ??= openPool());

    request.pool ??= openPool({
      max: Math.min(configured().poolMax ?? MAX_PER_REQUEST, MAX_PER_REQUEST),
    });

    return request.pool;
  }

  /** `query` connects through this too. */
  override connect(): Promise<PoolClient>;
  override connect(callback: Connected): void;
  override connect(callback?: Connected) {
    return callback ? this.own().connect(callback) : this.own().connect();
  }

  /** Lets go of the shared connections, and answers with the pool they are in. */
  release() {
    const { shared } = this;

    this.shared = null;

    return shared;
  }
}

let connected: { pool: RequestPool; database: Database } | null = null;

const connection = () => {
  if (connected) return connected;

  const pool = new RequestPool();

  connected = { pool, database: drizzle(pool, { schema, casing: 'snake_case' }) };

  return connected;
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

/**
 * Called once at startup (and by tests) before `db()` is used. It forgets the connections made
 * before: `closeDb` ends them first.
 */
export const configureDb = (next: DbOptions) => {
  processOptions = next;
  connected?.pool.release();
};

export const closeDb = async () => {
  await connected?.pool.release()?.end();
};

/**
 * Runs one Worker's request with connections of its own, made with `options` (else those of
 * `configureDb`). They end once everything that held them (`holdRequestPool`) has let go.
 */
export const perRequest = <T>(run: () => Promise<T>, options: DbOptions | null = null) =>
  requests.run({ options, pool: null, holds: 0 }, run);

/** Whether a Worker's request runs, which may keep nothing open for the next one. */
export const inRequest = () => requests.getStore() !== undefined;

const endPool = async (request: Request) => {
  const { pool } = request;

  request.pool = null;
  await pool?.end();
};

/** Ends the request's connections, those in use once they are given back. Later work opens new ones. */
export const endRequestPool = async () => {
  const request = requests.getStore();

  if (request) await endPool(request);
};

/**
 * Keeps the request's connections open until the function it answers with is called. The last
 * to let go ends them, also when it began to hold them after everything before had let go.
 */
export const holdRequestPool = () => {
  const request = requests.getStore();

  let isHeld = request !== undefined;

  if (request) request.holds += 1;

  return async () => {
    if (!request || !isHeld) return;

    isHeld = false;
    request.holds -= 1;

    if (!request.holds) await endPool(request);
  };
};

/**
 * Connections of a server that runs beside others in one process, as a Durable Object does: every
 * `run` shares them, the timers and the work it leaves behind too. They end once nothing holds them
 * (`holdRequestPool`), and the next one opens new ones.
 */
export const ownConnections = (options: DbOptions) => {
  const own: Request = { options, pool: null, holds: 0 };

  return {
    run: <T>(work: () => Promise<T>) =>
      requests.run(own, async () => {
        const letGo = holdRequestPool();

        try {
          return await work();
        } finally {
          await letGo();
        }
      }),
  };
};

/** Runs work with statements that take minutes: past the pooler, where the request's has a limit. */
export const withLongConnection = <T>(run: () => Promise<T>) => {
  const direct = requests.getStore()?.options?.direct;

  if (!direct) return run();

  return perRequest(async () => {
    const letGo = holdRequestPool();

    try {
      return await run();
    } finally {
      await letGo();
    }
  }, direct);
};
