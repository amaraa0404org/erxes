import { type SQL, sql } from 'drizzle-orm';
import { DatabaseError, type PoolClient, type QueryConfig } from 'pg';
import { ANSWER_MS, getPool, isPipelined, lossOf, statementLimit } from './client';
import { type Answer, drizzleOn, Level, through, type Way } from './level';
import type { Transaction } from './types';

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

/** Sends each statement at once, or after the answer to the one before where they can't travel together. */
const sender = () => {
  if (isPipelined()) return (send: () => Answer) => send();

  let before: Promise<unknown> = Promise.resolve();

  return (send: () => Answer) => {
    const answer = before.then(send);

    before = answer.catch(heard);

    return answer;
  };
};

interface Start {
  /** The `select` that says whose rows the transaction sees, `HELD` first. */
  enter: SQL;
  begin?: SQL;
  /** How long one statement may take, where that is longer than the pool's limit. */
  statementMs?: number;
}

/** pg reads its time limit for an answer from the statement too; its types don't say so. */
interface TimedQuery extends QueryConfig {
  query_timeout: number;
}

/** What Postgres answers every statement after one that failed. */
const isAfterFailure = (error: unknown) => error instanceof DatabaseError && error.code === '25P02';

/**
 * The connection. Statements travel together, so one that was refused only because another had
 * failed, or because the connection is lost, may be heard first: each says the reason itself.
 */
const lineOn = (client: PoolClient, statementMs?: number) => {
  let failure: Error | undefined;
  const inOrder = sender();

  return through(
    client,
    async (send) => {
      const loss = lossOf(client);

      if (loss) throw loss;

      try {
        return await inOrder(send);
      } catch (error) {
        if (failure && isAfterFailure(error)) throw failure;

        if (error instanceof Error) failure = error;

        throw error;
      }
    },
    (asked) => {
      if (!statementMs) return asked;

      const timed: TimedQuery = { ...asked, query_timeout: statementMs + ANSWER_MS };

      return timed;
    },
  );
};

interface Running {
  level: Level;
  /** Ends when the transaction runs in its scope; fails when it doesn't. */
  known: Promise<void>;
  /** Whether a statement of the work went out. */
  isSent: () => boolean;
  commit: () => Promise<void>;
}

/** Runs `run` in a transaction on a connection of the pool, which gets it back when it is quiet. */
const inTransaction = async <T>(
  { enter, begin = sql`begin`, statementMs }: Start,
  run: (running: Running) => Promise<T>,
) => {
  const client = await getPool().connect();
  const line = lineOn(client, statementMs);
  const own = drizzleOn(line);
  let broken = false;

  const start = async () => {
    // `execute` sends it now, where awaiting the query would send it later.
    const begins = own.execute(begin).execute();
    // For the transaction only: behind a pooler, what a connection starts with isn't kept.
    const enters = sql`${enter}, set_config('statement_timeout', ${String(statementMs ?? statementLimit())}, true)`;
    const [, entered] = await Promise.all([begins, own.execute<Entered>(enters).execute()]);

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
  const level = Level.of(line, way);

  // `run` waits for it too; until it does, a failure is no news.
  known.catch(heard);

  try {
    if (!proven.has(client)) await known;

    return await run({ level, known, isSent, commit });
  } catch (error) {
    level.drop();
    await own.execute(sql`rollback`).catch(() => {
      broken = true;
    });

    // The start's failure is the cause: the statements after it only say the transaction is over.
    await known;

    throw error;
  } finally {
    level.drop();
    await level.quiet();
    client.release(broken);
  }
};

/**
 * Runs `work` in a transaction that starts with `enter`. Each trip to Postgres costs milliseconds,
 * so the start and the first plain read of `work` go out together; Postgres runs them in order.
 */
export const transact = <T>(start: Start, work: (tx: Transaction) => Promise<T>) =>
  inTransaction(start, async ({ level, known, commit }) => {
    const result = await level.run(work);

    await known;
    await level.end();
    await commit();

    return result;
  });

/** `transact` for work that is one statement: with a plain read, the end goes out with it too. */
export const transactOnce = <T>(start: Start, statement: (tx: Transaction) => Statement<T>) =>
  inTransaction(start, async ({ level, known, isSent, commit }) => {
    const result = level.run((tx) => statement(tx).execute());

    // One that waits for the start would come after an end sent now.
    if (!isSent()) await result;

    const ended = commit();

    // What is asked from here on would run after the end.
    level.close();

    const [answer] = await Promise.all([result, ended]);

    await known;

    return answer;
  });
