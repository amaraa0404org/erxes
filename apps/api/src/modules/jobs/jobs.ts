import type { JobRetry } from '@erxes/core-contract';
import { type Db, newId, perHost, type Transaction, withOrg } from '@erxes/core-db';
import { withoutValues } from '@erxes/plugin-sdk/logger';
import { sql } from 'drizzle-orm';
import { fromDrizzle, type JobWithMetadata, type PgBoss, type Queue } from 'pg-boss';
import { z } from 'zod';
import { lateSince, withLateness } from '~/lib/lateness';
import { traced } from '~/logger';

/**
 * Background work runs on pg-boss (schema `core_queue`, installed by
 * `runMigrations`). pg-boss claims, retries with backoff, times out, keeps
 * failed jobs and runs the cron schedules; this module adds the tenant scope.
 * A job carries its organisation, `{ orgId, payload }`, and its handler runs
 * in `withOrg(orgId, ...)`. Jobs are added in the caller's transaction, so a
 * rollback drops them.
 */
/** The connection to it, which `startJobs` or `joinJobs` (`./runner.ts`) makes. */
export const connection = perHost((): PgBoss | null => null);

export const queue = () => {
  const boss = connection.get();

  if (!boss) throw new Error('startJobs() must run before jobs are queued');

  return boss;
};

/** pg-boss's statements on the caller's transaction (enqueue, settle, retry in one commit). */
export const inTransaction = (client: Pick<Db, 'execute'>) => ({ db: fromDrizzle(client, sql) });

/** 30 s, 1 min, 2 min … up to 6 hours: about four hours over 8 attempts. */
const DEFAULT_RETRY: JobRetry = { attempts: 8, delay: 30, maxDelay: 6 * 3600 };

/** A job as it runs: pg-boss's, without the signal, which can't go to another server. */
export type RunningJob = Omit<JobWithMetadata<unknown>, 'signal'>;

/** A queue and what works it: what `startJobs` creates, schedules and runs. */
export interface JobQueue {
  name: string;
  options: Omit<Queue, 'name'>;
  /**
   * How many jobs of this queue run at once; where many organisations share the server, twice as
   * many, and one organisation's half that number. A queue of one waits for the next poll after each
   * job, so a queue that can back up wants at least 2.
   */
  concurrency: number;
  /**
   * How many of one group (`group` on the job) run at once on one server, each queue's
   * `concurrency` then being its workers. Default: as above.
   */
  perGroup?: number;
  /**
   * It needs nothing its organisation's server keeps in memory, so the server that fetched it runs
   * it, and the other sleeps on.
   */
  anywhere?: boolean;
  /** A cron schedule (UTC) that adds a job each time it comes due. */
  cron?: string;
  /** Why its jobs run in a closed organisation too (`Definition.whileClosed`). */
  whileClosed?: string;
  /** Throws to fail the attempt. */
  run: (job: RunningJob) => Promise<void>;
}

export interface Job<P> {
  id: string;
  orgId: string;
  payload: P;
  dedupeKey: string | null;
  /** 1 on the first try. */
  attempt: number;
  /** No retry follows when this attempt fails. */
  lastAttempt: boolean;
}

interface OpenJob<P> extends Job<P> {
  /**
   * Ends the job in `tx`, so what `tx` writes commits once with it. Throws, which rolls `tx` back,
   * when this attempt timed out and another has the job.
   */
  finish: (tx: Transaction) => Promise<void>;
}

/**
 * `handle` throws to retry. An `atomic` job runs in the organisation's
 * transaction together with its completion: its writes and the job's end
 * commit as one. Any other job runs outside a transaction (HTTP calls), so it
 * must be idempotent: a job runs at least once. Its last writes are made once with `finish`.
 */
type Handler<P> =
  | { atomic: true; handle: (job: Job<P>, tx: Transaction) => Promise<void> }
  | { atomic?: false; handle: (job: OpenJob<P>) => Promise<void> };

/**
 * A job that waits for an AI employee. The run outlives a restart, so a retry joins it (the job's id
 * is `askTeamAgent`'s `runKey`); the waits outlast the minute a dead server keeps the conversation.
 */
export const AGENT_JOB = {
  retry: { attempts: 4, delay: 30, maxDelay: 120 },
  timeoutSeconds: 600,
  // Each only waits for a model.
  concurrency: 10,
} as const;

type Definition<P> = Handler<P> & {
  queue: string;
  /** Default: 8 attempts, 30 s first, up to 6 hours apart. */
  retry?: Partial<JobRetry>;
  /** Longest an attempt may run (seconds) before it counts as failed. Default 2 minutes. */
  timeoutSeconds?: number;
  concurrency?: number;
  /**
   * Why this work goes on while its organisation is closed; Postgres knows it by its queue's name
   * (`core_runs_while_closed`). It holds the jobs of every other queue, no attempt used, until the
   * organisation opens (`core_hold_job`, drizzle/0234_closed_means_stopped.sql).
   */
  whileClosed?: string;
  /** One group's share of it (`JobQueue`). */
  perGroup?: number;
  /** `JobQueue`'s: it only reads the database and calls out. */
  anywhere?: boolean;
  /** A job whose row goes as soon as it succeeds, instead of staying 7 days. A failed one stays. */
  forget?: (job: Job<P>) => boolean;
  /** After the last attempt failed, in the organisation's transaction (pg-boss's dead letter queue). */
  onDead?: (job: Job<P>, error: string, tx: Transaction) => Promise<void>;
};

export interface EnqueueInput {
  orgId: string;
  queue: string;
  payload: Record<string, unknown>;
  /** Run no earlier than this (delays, schedules). */
  runAt?: Date;
  /** One queued or running job per key: enqueueing it again adds nothing. */
  dedupeKey?: string;
}

/** What a job carries. Added for now by a late one, it is as late (`lateSince`). */
const dataOf = ({ orgId, payload, runAt }: Omit<EnqueueInput, 'queue'>): JobData => {
  const late = runAt && runAt.getTime() > Date.now() ? null : lateSince();

  return {
    orgId,
    payload,
    ...(late && { late: late.toISOString() }),
  };
};

/**
 * Adds jobs in the caller's transaction: they exist only if it commits.
 * Returns the ids of those added (a taken `dedupeKey` adds nothing).
 */
export const enqueueJobs = async (client: Pick<Db, 'execute'>, inputs: EnqueueInput[]) => {
  const names = [...new Set(inputs.map((input) => input.queue))];

  const ids = await Promise.all(
    names.map((name) =>
      queue().insert(
        name,
        inputs
          .filter((input) => input.queue === name)
          .map((input) => ({
            data: dataOf(input),
            startAfter: input.runAt,
            // Each organisation has its share of the workers (`startWorkers`).
            group: { id: input.orgId },
            // Exclusive queues allow one queued or running job per key.
            singletonKey: input.dedupeKey ?? newId(),
          })),
        { ...inTransaction(client), returnId: true },
      ),
    ),
  );

  return ids.flatMap((list) => list ?? []);
};

/** Adds one job; its id, or null when its `dedupeKey` is taken. */
export const enqueueJob = async (client: Pick<Db, 'execute'>, input: EnqueueInput) =>
  (await enqueueJobs(client, [input]))[0] ?? null;

/**
 * An error's message and up to three of its causes (Drizzle's "Failed query" hides why), without
 * the values of a statement that failed: it is stored and shown.
 */
export const describeError = (error: unknown) => {
  const parts: string[] = [];
  let current = withoutValues(error);

  for (let depth = 0; current && depth < 4; depth += 1) {
    if (current instanceof Error) {
      parts.push(current.message);
      current = current.cause;
    } else {
      parts.push(typeof current === 'string' ? current : JSON.stringify(current));
      current = undefined;
    }
  }

  return parts.join(' — ').slice(0, 2000);
};

/** What pg-boss stored for a failed attempt: the error we threw, serialized. */
const StoredError = z.object({ message: z.string() });

export const storedError = (output: unknown) =>
  StoredError.safeParse(output).data?.message ?? 'the attempt timed out or its worker stopped';

/** A queue's pg-boss settings: retries with backoff (core's default unless given) and its timeout. */
export const queueOptions = (definition: {
  retry?: Partial<JobRetry>;
  timeoutSeconds?: number;
}) => {
  const retry = { ...DEFAULT_RETRY, ...definition.retry };

  return {
    policy: 'exclusive',
    notify: true,
    retryLimit: retry.attempts - 1,
    retryDelay: retry.delay,
    retryBackoff: true,
    retryDelayMax: retry.maxDelay,
    expireInSeconds: definition.timeoutSeconds ?? 120,
  } satisfies Omit<Queue, 'name'>;
};

/** What every job carries; `defineJob` parses the payload with its own schema. */
export const JobData = z.object({
  orgId: z.string(),
  payload: z.unknown(),
  /** Written when a closed organisation opened: when the job was due, over 24 hours before. */
  late: z.string().optional(),
});

type JobData = z.infer<typeof JobData>;

/** Thrown in a job's last transaction when its attempt ended meanwhile: rolls its writes back. */
class AttemptEnded extends Error {
  constructor() {
    super('the attempt timed out and the job runs again');
  }
}

/**
 * Thrown by a job in the middle of its work when its organisation was closed meanwhile: it stops
 * here, and goes on from here once the organisation is open. No attempt is used.
 */
export class WorkspaceClosed extends Error {
  constructor() {
    super('the workspace was closed');
  }
}

/** Reads a pg-boss job's data, its payload with `payload`. */
const jobReader =
  <S extends z.ZodType>(payload: S) =>
  (raw: RunningJob, retryCount = raw.retryCount): Job<z.output<S>> => {
    const data = JobData.parse(raw.data);

    return {
      id: raw.id,
      orgId: data.orgId,
      payload: payload.parse(data.payload),
      dedupeKey: raw.singletonKey,
      attempt: retryCount + 1,
      lastAttempt: retryCount >= raw.retryLimit,
    };
  };

const dueAtOf = (raw: RunningJob) => {
  const late = JobData.safeParse(raw.data).data?.late;

  return late ? new Date(late) : null;
};

/** Runs a job's work, which can ask how late it is (`lateSince`). */
const started = (name: string, raw: RunningJob, work: () => Promise<void>) =>
  withLateness(dueAtOf(raw), () => traced(`job ${name}`, work));

/** Ends a job in `tx`; throws when its attempt ended meanwhile. */
const completeIn = async (tx: Transaction, name: string, job: RunningJob) => {
  const { affected } = await queue().complete(name, job, null, inTransaction(tx));

  if (!affected) throw new AttemptEnded();
};

/**
 * A kind of background work. `payload` parses the job's payload for `handle`
 * and `onDead` (a payload that doesn't parse fails the attempt) and types
 * `enqueue`.
 */
export const defineJob = <S extends z.ZodType<Record<string, unknown>, Record<string, unknown>>>(
  definition: Definition<z.output<S>> & { payload: S },
) => {
  const { queue: name, whileClosed } = definition;
  const deadName = `${name}.dead`;

  const jobOf = jobReader(definition.payload);

  const handle = async (raw: RunningJob) => {
    const job = jobOf(raw);

    const finish = (tx: Transaction) => completeIn(tx, name, raw);

    if (definition.atomic) {
      await withOrg(job.orgId, async (tx) => {
        await definition.handle(job, tx);
        await finish(tx);
      });
    } else {
      await definition.handle({ ...job, finish });

      // `raw` names the attempt: one that timed out leaves the row to the attempt that replaced it.
      if (definition.forget?.(job)) await queue().deleteJob(name, raw);
    }
  };

  const { onDead } = definition;

  const queues: JobQueue[] = [
    ...(onDead
      ? [
          {
            name: deadName,
            options: queueOptions({ retry: { attempts: 3, delay: 30, maxDelay: 300 } }),
            concurrency: 1,
            whileClosed,
            run: (raw: RunningJob) =>
              started(deadName, raw, async () => {
                const job = jobOf(raw, raw.sourceRetryCount ?? raw.retryLimit);

                await withOrg(job.orgId, (tx) => onDead(job, storedError(raw.sourceOutput), tx));
              }),
          },
        ]
      : []),
    {
      name,
      options: { ...queueOptions(definition), ...(onDead ? { deadLetter: deadName } : {}) },
      concurrency: definition.concurrency ?? 2,
      whileClosed,
      perGroup: definition.perGroup,
      anywhere: definition.anywhere,
      run: (raw: RunningJob) => started(name, raw, () => handle(raw)),
    },
  ];

  type Input = Omit<EnqueueInput, 'queue' | 'payload'> & { payload: z.input<S> };

  /**
   * Makes the job waiting with this dedupe key due at `runAt` (a retry waiting out its backoff
   * keeps its attempts), or adds one.
   */
  const enqueueAt = async (
    client: Db,
    input: Omit<Input, 'runAt'> & { dedupeKey: string; runAt: Date },
  ) => {
    await queue().upsert(name, dataOf(input), {
      singletonKey: input.dedupeKey,
      startAfter: input.runAt,
      group: { id: input.orgId },
      ...inTransaction(client),
    });
  };

  return {
    queue: name,
    queues,
    enqueue: (client: Pick<Db, 'execute'>, input: Input) =>
      enqueueJob(client, { ...input, queue: name }),
    /** Many in one insert. */
    enqueueAll: (client: Pick<Db, 'execute'>, inputs: Input[]) =>
      enqueueJobs(
        client,
        inputs.map((input) => ({ ...input, queue: name })),
      ),
    enqueueAt,
    /** Someone asked for it now: `enqueueAt` now. */
    enqueueNow: (client: Db, input: Omit<Input, 'runAt'> & { dedupeKey: string }) =>
      enqueueAt(client, { ...input, runAt: new Date() }),
  };
};

/**
 * Work across organisations on a cron schedule (UTC): one job per occurrence
 * for the whole deployment, run in its own trace. A failure retries once a
 * minute, up to three times; the next occurrence starts over.
 */
export const defineSchedule = (definition: {
  queue: string;
  cron: string;
  timeoutSeconds?: number;
  run: () => Promise<unknown>;
}) => ({
  queues: [
    {
      name: definition.queue,
      options: queueOptions({
        retry: { attempts: 3, delay: 60, maxDelay: 60 },
        timeoutSeconds: definition.timeoutSeconds,
      }),
      concurrency: 1,
      cron: definition.cron,
      run: async () => {
        await traced(definition.queue, definition.run);
      },
    } satisfies JobQueue,
  ],
});
