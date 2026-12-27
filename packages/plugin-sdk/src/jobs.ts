import { type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';

/** A transaction on core's database, as the plugin's own role (Drizzle's `tx`). */
interface Transaction {
  execute(query: SQL): PromiseLike<unknown>;
}

export interface JobInput {
  orgId: string;
  /** A job the manifest's `jobs` declares. */
  name: string;
  payload?: Record<string, unknown>;
  /** Run no earlier than this. */
  runAt?: Date;
  /** One queued or running job per key: queueing it again adds nothing. */
  dedupeKey?: string;
}

/**
 * Queues one of the plugin's jobs in its own transaction (`core_enqueue_job`),
 * so the job exists only if the transaction commits. Core then POSTs it to
 * `<api.url>/jobs/<name>` until the plugin answers 2xx. The database refuses a
 * name the manifest doesn't declare and an organisation without the plugin.
 */
export const enqueueJob = async (tx: Transaction, job: JobInput) => {
  await tx.execute(sql`select core_enqueue_job(
    ${job.orgId},
    ${job.name},
    ${JSON.stringify(job.payload ?? {})}::jsonb,
    ${job.runAt?.toISOString() ?? null}::timestamptz,
    ${job.dedupeKey ?? null}
  )`);
};

const DueRows = z.object({ rows: z.array(z.object({ due: z.string() })) });

/**
 * Those of `orgIds` where `question` is true: the answer to an `onlyWhenDue` job's question
 * (`verifyCoreJobQuestion`). One statement asks it in one organisation after the other
 * (`core_due_in`), so row level security shows it that organisation's rows alone, as in `withOrg`:
 * write it without an organisation filter, on columns an index has. An organisation whose own values
 * break it (a time zone Postgres doesn't know) counts as due.
 *
 *   const due = await dueOrganizations(db, question.orgIds, exists(
 *     db.select({ one: sql`1` }).from(posts)
 *       .where(and(eq(posts.status, 'scheduled'), lte(posts.publishAt, sql`now()`)))));
 */
export const dueOrganizations = async (db: Transaction, orgIds: string[], question: SQL) => {
  if (!orgIds.length) return [];

  // The question goes as text with its values written into it, as a parameter can't reach inside.
  // The quote around it is made up each time, so no value can end it.
  const quote = sql.raw(`$q${crypto.randomUUID().replaceAll('-', '')}$`);

  const answer = await db.execute(
    sql`select core_due_in(${sql.param(orgIds)}::text[], ${quote}${question.inlineParams()}${quote}) as due`,
  );

  return DueRows.parse(answer).rows.map(({ due }) => due);
};
