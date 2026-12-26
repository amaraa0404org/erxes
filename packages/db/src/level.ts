import { AsyncLocalStorage } from 'node:async_hooks';
import {
  createTableRelationsHelpers,
  type ExtractTablesWithRelations,
  extractTablesRelationalConfig,
  type Name,
  sql,
} from 'drizzle-orm';
import { NodePgSession, NodePgTransaction } from 'drizzle-orm/node-postgres';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { PoolClient, QueryConfig, QueryResult } from 'pg';
import * as schema from './schema';
import type { Transaction } from './types';

const { tables, tableNamesMap } = extractTablesRelationalConfig<
  ExtractTablesWithRelations<typeof schema>
>(schema, createTableRelationsHelpers);

const relational = { fullSchema: schema, schema: tables, tableNamesMap };

const dialect = new PgDialect({ casing: 'snake_case' });

/** Drizzle on one connection. */
export const drizzleOn = (client: PoolClient): Transaction =>
  new NodePgTransaction(dialect, new NodePgSession(client, dialect, relational), relational);

export type Answer = Promise<QueryResult>;

/** Sends a statement, waits with it, or refuses to. */
export type Way = (send: () => Answer, text: string) => Answer;

const isKeyOf = <T extends object>(of: T, key: PropertyKey): key is keyof T => key in of;

/** The connection with its statements going `way`, each changed by `change` before. */
export const through = (
  client: PoolClient,
  way: Way,
  change: (asked: QueryConfig) => QueryConfig = (asked) => asked,
) => {
  const query = (asked: QueryConfig, values: unknown[]) =>
    way(() => client.query(change(asked), values), asked.text);

  return new Proxy(client, {
    get: (of, key) => {
      if (key === 'query') return query;

      return isKeyOf(of, key) ? of[key] : undefined;
    },
  });
};

const refused = () =>
  Promise.reject(new Error('This transaction has ended, and takes no more statements'));

/** How long work waits for the savepoint beside it while Postgres is asked nothing. */
const TURN_MS = 30_000;

/** Work that waits for the savepoint beside it to end. */
interface Waiter {
  go: () => void;
  refuse: () => void;
}

/** The connection of one transaction, for all its levels. */
interface Connection {
  client: PoolClient;
  way: Way;
  unanswered: Set<Answer>;
  /** When the last answer came. */
  answeredAt: number;
  /** Each gets a name of its own: Postgres keeps one that was rolled back to. */
  savepoints: number;
  /** The transaction is over: whatever is asked of it is refused. */
  over: boolean;
}

/** The level that asks: the transaction or savepoint whose work is running. */
const working = new AsyncLocalStorage<Level>();

/**
 * One transaction, or one savepoint inside it.
 *
 * Postgres knows one line of statements, so a level has one savepoint open at a time. What is asked
 * of the level meanwhile waits until that has ended. The savepoint's own work never waits for it:
 * what it asks belongs to the savepoint, also through the `tx` of a level around it.
 *
 * Work can outlive its level: when one branch of a `Promise.all` fails, the others go on. Whatever
 * is asked of a level that has ended is refused.
 */
export class Level {
  readonly tx: Transaction;
  private readonly name: Name;
  /** Its own statements, `savepoint` and what ends one: they neither wait nor count as work. */
  private readonly own: Transaction;
  private readonly connection: Connection;
  private readonly around: Level | null;
  /** The level whose work opened this one, maybe of another transaction. */
  private asker = Level.living(working.getStore());
  private readonly waiting = new Set<Waiter>();
  /** The savepoint open in it. */
  private inner: Level | null = null;
  /** It takes no more work. */
  private closed = false;
  /** What it did is taken back, or its transaction is over: nothing at all is sent for it. */
  private gone = false;
  /** Set once its end is on its way to Postgres: settles when that is done. */
  private leaving: Promise<void> | null = null;

  constructor(connection: Connection, around: Level | null = null) {
    this.connection = connection;
    this.around = around;
    this.name = sql.identifier(`sp${connection.savepoints}`);
    connection.savepoints += 1;
    this.own = drizzleOn(through(connection.client, (send, text) => this.put(send, text)));
    this.tx = drizzleOn(
      through(connection.client, (send, text) => {
        const level = this.place();

        return level.inTurn(() => level.put(() => (level.closed ? refused() : send()), text));
      }),
    );
    this.tx.transaction = (work) => this.place().savepoint(work);
  }

  /** The level of a new transaction, its statements going `way`. */
  static of(client: PoolClient, way: Way) {
    return new Level({
      client,
      way,
      unanswered: new Set(),
      answeredAt: 0,
      savepoints: 0,
      over: false,
    });
  }

  /**
   * `level`, or the nearest that asked for it in a transaction still going on. The others are let
   * go: work that starts the next transaction from inside the last would keep them all.
   */
  private static living(level: Level | undefined) {
    let living = level;

    while (living?.connection.over) living = living.asker;

    return living;
  }

  run<T>(work: (tx: Transaction) => T): T {
    return working.run(this, () => work(this.tx));
  }

  /**
   * Its work is done: it takes no more. A savepoint still at work is taken back, and its caller
   * hears that it failed; one that is ending ends first.
   */
  async end() {
    if (this.closed) return refused();

    this.close();

    const { inner } = this;

    if (inner?.leaving) await inner.leaving;
    else if (inner) await this.takeBack(inner);
  }

  /** Takes no more work, and lets what is on its way arrive. */
  close() {
    this.closed = true;
    this.waiting.forEach((waiter) => waiter.refuse());
  }

  /** Sends nothing more, for itself and the savepoints open in it. */
  drop() {
    this.gone = true;
    this.close();
    this.inner?.drop();
  }

  /** The transaction is over. Ends once no statement of it is on its way. */
  quiet() {
    this.connection.over = true;
    this.asker = Level.living(this.asker);

    return Promise.allSettled(this.connection.unanswered);
  }

  private isBusy() {
    return this.inner !== null;
  }

  private isIn(level: Level): boolean {
    return this === level || (this.around?.isIn(level) ?? false);
  }

  /** Where what is asked of this level belongs: in the savepoint of it whose work asks. */
  private place(): Level {
    for (let level = working.getStore(); level; level = level.asker) {
      if (level.isIn(this)) return level;
    }

    return this;
  }

  private put(send: () => Answer, text: string) {
    const { connection } = this;
    const { way, unanswered } = connection;
    const answer = way(() => (this.gone ? refused() : send()), text);

    const answered = () => {
      unanswered.delete(answer);
      connection.answeredAt = performance.now();
    };

    unanswered.add(answer);
    answer.then(answered, answered);

    return answer;
  }

  /** Does `act` as soon as no savepoint is open in this level, in the order asked. */
  private inTurn<T>(act: () => Promise<T>): Promise<T> {
    if (this.closed) return refused();

    if (!this.isBusy()) return act();

    const { promise, resolve } = Promise.withResolvers<T>();

    const answer = (how: () => Promise<T>) => () => {
      clearTimeout(timer);
      this.waiting.delete(waiter);
      resolve(how());
    };

    const waiter: Waiter = { go: answer(act), refuse: answer(refused) };

    const tooLong = answer(() =>
      Promise.reject(
        new Error(
          `Waited for a savepoint beside it, while this transaction asked Postgres nothing for ${TURN_MS / 1000} s`,
        ),
      ),
    );

    // Work that goes on, here or in the savepoints before it in the line, is waited for.
    const look = () => {
      const { unanswered, answeredAt } = this.connection;
      const left = unanswered.size ? TURN_MS : answeredAt + TURN_MS - performance.now();

      if (left > 0) timer = setTimeout(look, left);
      else tooLong();
    };

    let timer = setTimeout(look, TURN_MS);

    this.waiting.add(waiter);

    return promise;
  }

  private async savepoint<T>(work: (tx: Transaction) => Promise<T>): Promise<T> {
    const inner = new Level(this.connection, this);
    const { promise: left, resolve: leave } = Promise.withResolvers<void>();

    try {
      await this.inTurn(() => {
        this.inner = inner;

        return this.own.execute(sql`savepoint ${inner.name}`).execute();
      });

      return await this.workIn(inner, work, left);
    } finally {
      leave();

      if (this.inner === inner) this.next();
    }
  }

  /** Runs `work` in the savepoint `inner` and ends it; `left` settles when that is done. */
  private async workIn<T>(
    inner: Level,
    work: (tx: Transaction) => Promise<T>,
    left: Promise<void>,
  ): Promise<T> {
    try {
      const result = await inner.run(work);

      await inner.end();

      // Taken back while its own savepoint ended.
      if (inner.gone) return await refused();

      inner.leaving = left;
      await this.own.execute(sql`release savepoint ${inner.name}`);

      return result;
    } catch (error) {
      if (!inner.gone) {
        inner.leaving = left;
        // When this fails too, Postgres refuses the rest of the transaction.
        await this.takeBack(inner).catch(() => undefined);
      }

      throw error;
    }
  }

  private async takeBack(inner: Level) {
    inner.drop();
    await this.own.execute(sql`rollback to savepoint ${inner.name}`);
  }

  /** No savepoint is open any more: whoever waited goes, up to the next one that opens. */
  private next() {
    this.inner = null;

    for (const waiter of this.waiting) {
      if (this.isBusy()) return;

      waiter.go();
    }
  }
}
