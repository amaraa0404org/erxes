import {
  createTableRelationsHelpers,
  type ExtractTablesWithRelations,
  extractTablesRelationalConfig,
  type SQL,
  sql,
} from 'drizzle-orm';
import { NodePgSession, NodePgTransaction } from 'drizzle-orm/node-postgres';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { PoolClient, QueryConfig, QueryResult } from 'pg';
import { getPool } from './client';
import * as schema from './schema';
import type { Transaction } from './types';

const { tables, tableNamesMap } = extractTablesRelationalConfig<
  ExtractTablesWithRelations<typeof schema>
>(schema, createTableRelationsHelpers);

const relational = { fullSchema: schema, schema: tables, tableNamesMap };

const dialect = new PgDialect({ casing: 'snake_case' });

const transactionOn = (client: PoolClient, depth = 0): Transaction =>
  new NodePgTransaction(dialect, new NodePgSession(client, dialect, relational), relational, depth);

/** A statement not sent yet: a drizzle query. */
export interface Statement<T> {
  execute: () => Promise<T>;
}

/**
 * Whether row level security holds for the connection's role, read by the first statement of
 * every scope, so it costs no round trip and holds behind a transaction pooler too.
 */
export const HELD = sql`row_security_active('core_organizations') as held`;

/** What a scope's first statement answers: it selects `HELD`. */
export interface Entered extends Record<string, unknown> {
  held: boolean;
}

/**
 * Queries carry no organisation filter (`erxes/no-org-filter`): as a superuser or a role with
 * BYPASSRLS, one meant for an organisation would reach them all. So such a role gets no scope.
 */
export const assertHeld = ({ rows }: { rows: Entered[] }) => {
  if (rows[0]?.held) return;

  throw new Error(
    "This database role bypasses row level security, so a query for one organisation would reach every one. Connect as the runtime role: DATA_URL with its login, or DATA_ROLE next to the owner's (pnpm db:grant <role> makes one). Only migrations run as the owner (DATA_MIGRATION_URL).",
  );
};

type Answer = Promise<QueryResult>;

/** Sends a statement, or refuses to. */
type Way = (send: () => Answer, text: string) => Answer;

const isKeyOf = <T extends object>(of: T, key: PropertyKey): key is keyof T => key in of;

/** The connection with its statements going `way`. */
const through = (client: PoolClient, way: Way) => {
  const query = (asked: QueryConfig, values: unknown[]) =>
    way(() => client.query(asked, values), asked.text);

  return new Proxy(client, {
    get: (of, key) => {
      if (key === 'query') return query;

      return isKeyOf(of, key) ? of[key] : undefined;
    },
  });
};

const refused = () =>
  Promise.reject(new Error('This transaction has ended, and takes no more statements'));

/**
 * One transaction, or one savepoint inside it. Work can outlive it: when one branch of a
 * `Promise.all` fails, the others go on. From `close` on, every statement asked of it is refused,
 * also in a savepoint that is still open, since those go through their transaction's.
 */
const levelOn = (client: PoolClient, depth: number, way: Way = (send) => send()) => {
  const unanswered = new Set<Answer>();
  let closed = false;

  const line = through(client, (send, text) => {
    if (closed) return refused();

    const answer = way(() => (closed ? refused() : send()), text);
    const answered = () => unanswered.delete(answer);

    unanswered.add(answer);
    answer.then(answered, answered);

    return answer;
  });

  const tx = transactionOn(line, depth);

  tx.transaction = async (work) => {
    const name = sql.identifier(`sp${depth + 1}`);
    const inner = levelOn(line, depth + 1);

    await tx.execute(sql`savepoint ${name}`);

    try {
      const result = await work(inner.tx);

      inner.close();
      await tx.execute(sql`release savepoint ${name}`);

      return result;
    } catch (error) {
      inner.close();
      // When this fails too, Postgres refuses the rest of the transaction.
      await tx.execute(sql`rollback to savepoint ${name}`).catch(() => undefined);

      throw error;
    }
  };

  return {
    tx,
    close: () => {
      closed = true;
    },
    /** Ends once no statement of it is on its way. */
    quiet: () => Promise.allSettled(unanswered),
  };
};

/**
 * A query that reads columns or counts rows: it changes nothing, so it may go out before Postgres
 * said the transaction it is meant for has started.
 */
const isPlainRead = (text: string) => /^select (?:distinct )?(?:"|count\()/.test(text);

/** The way of a transaction's statements while its start is under way: in order, and none lost. */
const wayAfter = (started: Promise<void>) => {
  let waiting = 0;
  let begun = false;
  let isSent = false;

  const go = (send: () => Answer) => {
    isSent = true;

    return send();
  };

  const way: Way = async (send, text) => {
    if (begun && !waiting) return go(send);

    if (!waiting && isPlainRead(text)) {
      // Nobody gets its rows before the start is known to be good.
      const [, answer] = await Promise.all([started, go(send)]);

      return answer;
    }

    waiting += 1;

    try {
      await started;
    } finally {
      waiting -= 1;
    }

    return send();
  };

  const begin = async () => {
    await started;
    begun = true;
  };

  return { way, known: begin(), isSent: () => isSent };
};

/** Connections whose role was seen to be held: work starts on one only after that. */
const proven = new WeakSet<PoolClient>();

const heard = () => undefined;

interface Start {
  /** The statement that says whose rows the transaction sees. It selects `HELD`. */
  enter: SQL;
  begin?: SQL;
}

type Level = ReturnType<typeof levelOn>;

interface Running extends Level {
  /** Ends when the transaction runs in its scope; fails when it doesn't. */
  known: Promise<void>;
  /** Whether a statement of the work went out. */
  isSent: () => boolean;
  commit: () => Promise<void>;
}

/** Runs `run` in a transaction on a connection of the pool, which gets it back when it is quiet. */
const inTransaction = async <T>(
  { enter, begin = sql`begin` }: Start,
  run: (running: Running) => Promise<T>,
) => {
  const client = await getPool().connect();
  const own = transactionOn(client);
  let broken = false;

  const start = async () => {
    // `execute` sends it now, where awaiting the query would send it later.
    const begins = own.execute(begin).execute();
    const [, entered] = await Promise.all([begins, own.execute<Entered>(enter).execute()]);

    assertHeld(entered);
    proven.add(client);
  };

  const commit = async () => {
    const { command } = await own.execute(sql`commit`).execute();

    // Postgres's answer when a statement had failed, also one whose error the work didn't pass on.
    if (command === 'ROLLBACK') {
      throw new Error('A statement of this transaction failed, so none of it was saved');
    }
  };

  const { way, known, isSent } = wayAfter(start());
  const level = levelOn(client, 0, way);

  // `run` waits for it too; until it does, a failure is no news.
  known.catch(heard);

  try {
    if (!proven.has(client)) await known;

    return await run({ ...level, known, isSent, commit });
  } catch (error) {
    level.close();
    await own.execute(sql`rollback`).catch(() => {
      broken = true;
    });

    // The start's failure is the cause: the statements after it only say the transaction is over.
    await known;

    throw error;
  } finally {
    level.close();
    await level.quiet();
    client.release(broken);
  }
};

/**
 * Runs `work` in a transaction that starts with `enter`. Each trip to Postgres costs milliseconds,
 * so the start and the first plain read of `work` go out together; Postgres runs them in order.
 */
export const transact = <T>(start: Start, work: (tx: Transaction) => Promise<T>) =>
  inTransaction(start, async ({ tx, known, close, commit }) => {
    const result = await work(tx);

    await known;
    close();
    await commit();

    return result;
  });

/** `transact` for work that is one statement: with a plain read, the end goes out with it too. */
export const transactOnce = <T>(start: Start, statement: (tx: Transaction) => Statement<T>) =>
  inTransaction(start, async ({ tx, known, isSent, close, commit }) => {
    const result = statement(tx).execute();

    // One that waits for the start would come after an end sent now.
    if (!isSent()) await result;

    const ended = commit();

    // What is asked from here on would run after the end.
    close();

    const [answer] = await Promise.all([result, ended]);

    await known;

    return answer;
  });
