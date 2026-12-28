import { hostname } from 'node:os';
import { type Isolation, newId, schema, withStorage } from '@erxes/core-db';
import { and, eq, isNull, like, lt, or, sql } from 'drizzle-orm';
import { fail } from '~/http/errors';
import { logger } from '~/logger';
import { objectHost } from './agentHost';
import { AgentStorage } from './durable/agentStorage';
import type { StorageDatabase, Tx } from './durable/database';

/** How long a storage stays this server's after its last renewal; past it another server may take it. */
const LEASE_SECONDS = 60;

const RENEW_MS = (LEASE_SECONDS * 1000) / 3;

const LEASE_UNTIL = sql`now() + make_interval(secs => ${LEASE_SECONDS})`;

const log = logger.child({ component: 'agents' });

/** This API server; each open storage adds its own id, so even this server can't open it twice. */
const SERVER = `${hostname()}:${process.pid}`;

/** The Durable Object that runs the conversation on Workers: there is one for each. */
const OBJECT = 'agent-object';

const { agentDurableMetadata: metadata } = schema;

/** Another API server runs the storage now: `owner`, when its lease says so. */
export class StorageBusy extends Error {
  constructor(
    message: string,
    readonly owner: string | null = null,
  ) {
    super(message);
  }
}

/** Rethrows `StorageBusy` as ASSISTANT_BUSY, for a request; anything else as it is. */
export const busy = (error: unknown) => {
  if (error instanceof StorageBusy) {
    throw fail('ASSISTANT_BUSY', 'Another server runs this conversation; try again shortly');
  }

  throw error;
};

/**
 * One storage's transactions on core's pool. Every transaction sets `app.org_id` and
 * `pi.storage_key` locally, so row level security keeps it to that storage, as `withOrg` does for a
 * request. The storage has a lease in its metadata row: opening takes it, a timer renews it while
 * the storage is open, and every write transaction first extends it where this storage still owns
 * it, holding the row until commit. Another server takes the lease only once it ran out, and then
 * this one's next write fails, so two servers never both write one storage. A conversation's own
 * object takes it at once from the copy of itself that ran before, which a restart cut off.
 * Operations run one at a time in admission order.
 */
class AgentDatabase implements StorageDatabase {
  private tail: Promise<unknown> = Promise.resolve();
  private closing: Promise<void> | undefined;
  private failure: Error | undefined;
  private renewal: NodeJS.Timeout | undefined;
  private renewing = false;
  private readonly isObject = objectHost() !== undefined;
  private readonly owner = `${this.isObject ? OBJECT : SERVER}:${newId()}`;

  constructor(
    private readonly orgId: string,
    private readonly storageKey: string,
    private readonly readOnly: boolean,
  ) {}

  private enqueue<T>(operation: () => Promise<T>) {
    if (this.closing) return Promise.reject(new Error('The agent storage is closed'));

    const result = this.tail.then(() => {
      if (this.failure) throw this.failure;

      return operation();
    });

    this.tail = result.catch(() => undefined);

    return result;
  }

  private async fence(tx: Tx) {
    const held = await tx
      .update(metadata)
      .set({ leaseUntil: LEASE_UNTIL })
      .where(and(eq(metadata.singleton, 1), eq(metadata.leaseOwner, this.owner)))
      .returning({ singleton: metadata.singleton });

    if (held.length === 0) {
      this.failure = new StorageBusy(`Lost the lease of ${this.storageKey}`);
      throw this.failure;
    }
  }

  private inTransaction<T>(isolation: Isolation, fenced: boolean, run: (tx: Tx) => Promise<T>) {
    return withStorage(this.orgId, this.storageKey, isolation, async (tx) => {
      if (fenced) await this.fence(tx);

      return run(tx);
    });
  }

  /** Reads in one transaction that sees each statement's committed state. */
  read<T>(run: (tx: Tx) => Promise<T>) {
    return this.enqueue(() => this.inTransaction('read committed', false, run));
  }

  /** Reads in one transaction that sees one committed state throughout. */
  snapshot<T>(run: (tx: Tx) => Promise<T>) {
    return this.enqueue(() => this.inTransaction('repeatable read', false, run));
  }

  /** Writes in one transaction, while this storage holds the lease. */
  write<T>(run: (tx: Tx) => Promise<T>) {
    if (this.readOnly) return Promise.reject(new Error(`${this.storageKey} is open read-only`));

    return this.enqueue(() => this.inTransaction('read committed', true, run));
  }

  /**
   * Takes the lease when no server holds it or it ran out, creating the storage's metadata row the
   * first time, and renews it from then on. A read-only storage takes none: it reads what the
   * server running it committed.
   */
  async acquire() {
    if (this.readOnly) return;

    const holder = await this.enqueue(() =>
      this.inTransaction('read committed', false, async (tx) => {
        // A new storage's counters: pi's ids and commit seqs start here.
        await tx
          .insert(metadata)
          .values({ singleton: 1, nextId: 2, nextSeq: 1 })
          .onConflictDoNothing({ target: [metadata.storageKey, metadata.singleton] });

        const taken = await tx
          .update(metadata)
          .set({ leaseOwner: this.owner, leaseUntil: LEASE_UNTIL })
          .where(
            and(
              eq(metadata.singleton, 1),
              or(
                isNull(metadata.leaseOwner),
                lt(metadata.leaseUntil, sql`now()`),
                this.isObject ? like(metadata.leaseOwner, `${OBJECT}:%`) : undefined,
              ),
            ),
          )
          .returning({ singleton: metadata.singleton });

        if (taken.length > 0) return null;

        const [row] = await tx
          .select({ owner: metadata.leaseOwner })
          .from(metadata)
          .where(eq(metadata.singleton, 1));

        return { owner: row?.owner ?? null };
      }),
    );

    if (holder) throw new StorageBusy(`Another server runs ${this.storageKey}`, holder.owner);

    this.renewal = setInterval(() => void this.renew(), RENEW_MS);
    this.renewal.unref();
  }

  private async renew() {
    if (this.renewing) return;

    this.renewing = true;

    try {
      await this.write(async () => undefined);
    } catch (error) {
      if (this.failure) clearInterval(this.renewal);
      log.warn({ err: error, storageKey: this.storageKey }, 'agents: could not renew a lease');
    } finally {
      this.renewing = false;
    }
  }

  private async release() {
    clearInterval(this.renewal);
    await this.tail;

    if (this.failure || this.readOnly) return;

    try {
      await this.inTransaction('read committed', false, (tx) =>
        tx
          .update(metadata)
          .set({ leaseOwner: null, leaseUntil: null })
          .where(and(eq(metadata.singleton, 1), eq(metadata.leaseOwner, this.owner))),
      );
    } catch (error) {
      log.warn({ err: error, storageKey: this.storageKey }, 'agents: could not release a lease');
    }
  }

  /** Waits for the operations underway, then gives the lease back; later operations reject. */
  close() {
    this.closing ??= this.release();

    return this.closing;
  }
}

/**
 * Opens one agent conversation's storage for this server, such as `assistant:<threadId>`. Throws
 * `StorageBusy` while another server runs it. `readOnly` takes no lease, for a server that only shows
 * a conversation another one runs; its writes reject.
 */
export const openAgentStorage = (orgId: string, storageKey: string, { readOnly = false } = {}) =>
  AgentStorage.open(new AgentDatabase(orgId, storageKey, readOnly));

/** A conversation's storage to read, or none before its first run: until then it has nothing. */
export const readAgentStorage = async (orgId: string, storageKey: string) => {
  const database = new AgentDatabase(orgId, storageKey, true);

  const ran = await database.read(async (tx) => {
    const [row] = await tx
      .select({ singleton: metadata.singleton })
      .from(metadata)
      .where(eq(metadata.singleton, 1));

    return row !== undefined;
  });

  if (ran) return AgentStorage.open(database);

  await database.close();

  return undefined;
};
