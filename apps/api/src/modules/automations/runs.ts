import type { FINISHED_RUN_STATUSES } from '@erxes/core-db/enums';
import type { AutomationStep } from '@erxes/core-contract';
import {
  automationRuns,
  automationRunSteps,
  automations,
  automationVersions,
  type ContentType,
  type Db,
  newId,
  runAs,
  system,
} from '@erxes/core-db';
import { and, eq, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { memberOf } from '~/http/members';
import { withRunCause } from '~/lib/causation';
import { logger } from '~/logger';
import { publishCoreEvents } from '~/modules/events/events.service';
import { enqueueJob } from '~/modules/jobs/jobs';
import { notify } from '~/modules/notifications/notifications.service';
import { type Cursor, sameCursor, stepAt } from './cursor';

export const log = logger.child({ component: 'automations' });

export type RunRow = typeof automationRuns.$inferSelect;

export type RunContext = Record<string, unknown>;

export type SubjectRef = { type: ContentType; id: string };

export const subjectRefOf = (run: Pick<RunRow, 'subjectType' | 'subjectId'>): SubjectRef | null =>
  run.subjectType && run.subjectId ? { type: run.subjectType, id: run.subjectId } : null;

type VersionRef = { automationId: string; version: number };

/** The event type of a test: a run of a version published for it alone, of an automation left off. */
export const TEST_RUN = 'test';

/**
 * The definitions of these automation versions in one query; look one up with
 * `get(automationId, version)`. `actorOf` is who a run acts as: the member who turned its
 * automation on, or the one who started the test.
 */
export const definitionsOf = async (tx: Db, versions: VersionRef[]) => {
  const rows = versions.length
    ? await tx
        .select({
          automationId: automationVersions.automationId,
          version: automationVersions.version,
          definition: automationVersions.definition,
          publishedBy: automationVersions.publishedBy,
        })
        .from(automationVersions)
        .where(
          or(
            ...versions.map((ref) =>
              and(
                eq(automationVersions.automationId, ref.automationId),
                eq(automationVersions.version, ref.version),
              ),
            ),
          ),
        )
    : [];

  const byVersion = new Map(rows.map((row) => [`${row.automationId}@${row.version}`, row]));

  const versionOf = (automationId: string, version: number) =>
    byVersion.get(`${automationId}@${version}`);

  return {
    get: (automationId: string, version: number) =>
      versionOf(automationId, version)?.definition ?? null,
    actorOf: (
      run: Pick<RunRow, 'automationId' | 'version' | 'eventType'>,
      activatedBy: string | null | undefined,
    ) =>
      (run.eventType === TEST_RUN
        ? versionOf(run.automationId, run.version)?.publishedBy
        : activatedBy) ?? null,
  };
};

export const definitionOf = async (tx: Db, automationId: string, version: number) =>
  (await definitionsOf(tx, [{ automationId, version }])).get(automationId, version);

/**
 * The member an automation acts as (`runAs`), with their role's permissions
 * read now: a member who was disabled or lost a permission can't keep acting
 * through it.
 */
export const automationMember = async (orgId: string, userId: string | null) => {
  if (!userId) throw new Error('Nobody turned this automation on');

  const member = await memberOf(orgId, userId);

  if (!member) throw new Error('The member who turned this automation on is no longer active');

  return member;
};

export const RunPayload = z.object({ runId: z.string() });

/** One run's row, locked for this transaction, if it is still in progress. */
export const lockLiveRun = async (tx: Db, runId: string) => {
  const [run] = await tx
    .select()
    .from(automationRuns)
    .where(eq(automationRuns.id, runId))
    .for('update')
    .limit(1);

  return run && (run.status === 'running' || run.status === 'waiting') ? run : null;
};

type StepEntry = Pick<
  typeof automationRunSteps.$inferInsert,
  'status' | 'input' | 'output' | 'error' | 'attempt' | 'startedAt'
>;

const logStep = (tx: Db, run: RunRow, step: AutomationStep, entry: StepEntry) =>
  tx.insert(automationRunSteps).values({
    id: newId(),
    runId: run.id,
    stepId: step.id,
    type: step.type === 'action' ? step.action : step.type,
    ...entry,
  });

export const finishRun = (
  tx: Db,
  runId: string,
  status: (typeof FINISHED_RUN_STATUSES)[number],
  ending: { error?: string; goal?: boolean; context?: RunContext } = {},
) =>
  tx
    .update(automationRuns)
    .set({
      status,
      error: ending.error ?? null,
      finishedAt: sql`now()`,
      waitingUntil: null,
      waitEvent: null,
      ...(ending.goal ? { goalReachedAt: sql`now()` } : {}),
      ...(ending.context ? { context: ending.context } : {}),
      updatedAt: sql`now()`,
    })
    .where(eq(automationRuns.id, runId));

/** Logs a finished step, records its output and moves the run on (or finishes it). */
export const continueAfter = async (
  tx: Db,
  run: RunRow,
  step: AutomationStep,
  context: RunContext,
  entry: {
    input: unknown;
    output: unknown;
    next: Cursor | null;
    attempt: number;
    startedAt: Date;
    /** Why the step did nothing. */
    skipped?: string;
  },
) => {
  const steps = z.record(z.string(), z.unknown()).safeParse(context.steps).data ?? {};
  const updated = { ...context, steps: { ...steps, [step.id]: { output: entry.output } } };

  const { next: _next, skipped, ...logged } = entry;

  await logStep(
    tx,
    run,
    step,
    skipped ? { ...logged, status: 'skipped', error: skipped } : { ...logged, status: 'succeeded' },
  );

  if (!entry.next) {
    await finishRun(tx, run.id, 'succeeded', { context: updated });

    return;
  }

  await tx
    .update(automationRuns)
    .set({
      context: updated,
      cursor: entry.next,
      status: 'running',
      waitingUntil: null,
      waitEvent: null,
      updatedAt: sql`now()`,
    })
    .where(eq(automationRuns.id, run.id));
  await queueAdvance(tx, run, entry.next);
};

export const ADVANCE_QUEUE = 'automation.advance';

/** Queues the run's step at `cursor`, now or at `runAt` (a delay, a wait's time limit). */
/** The job that advances a run at `cursor`. */
export const advanceJob = (run: Pick<RunRow, 'id' | 'orgId'>, cursor: Cursor, runAt?: Date) => ({
  orgId: run.orgId,
  queue: ADVANCE_QUEUE,
  payload: { runId: run.id },
  runAt,
  // One job per run, position and time: a step is never queued twice.
  dedupeKey: `${run.id}:${cursor.join('.')}:${runAt ? runAt.getTime() : 'now'}`,
});

export const queueAdvance = (
  tx: Db,
  run: Pick<RunRow, 'id' | 'orgId'>,
  cursor: Cursor,
  runAt?: Date,
) => enqueueJob(tx, advanceJob(run, cursor, runAt));

/**
 * Tells whoever turned the automation on that a run failed, collapsed to one
 * notification an hour per automation so a broken one doesn't flood them.
 */
const notifyFailure = async (
  tx: Db,
  run: RunRow,
  automation: typeof automations.$inferSelect,
  error: string,
) => {
  const ownerId = automation.activatedBy;

  if (!ownerId) return;

  const hour = new Date().toISOString().slice(0, 13);

  await runAs(system('automation failed'), () =>
    notify(tx, {
      userIds: [ownerId],
      kind: 'core.automation.failed',
      title: `“${automation.name}” failed`,
      body: error.slice(0, 500),
      link: `/automations/${automation.id}`,
      priority: 'high',
      entityType: 'automation',
      entityId: automation.id,
      dedupeKey: `automation-failed:${automation.id}:${hour}`,
      data: { runId: run.id },
    }),
  ).catch((notifyError: unknown) =>
    log.warn({ run: run.id, err: notifyError }, 'could not notify about a failed run'),
  );
};

const publishFailure = (
  tx: Db,
  run: RunRow,
  automation: typeof automations.$inferSelect,
  failure: { error: string; stepId: string | null },
) =>
  withRunCause(
    {
      runId: run.id,
      automationId: automation.id,
      automationName: automation.name,
      depth: run.depth,
    },
    () =>
      runAs(system('automation failed'), () =>
        publishCoreEvents(tx, {
          type: 'core.automation.failed',
          entityType: 'automation',
          entityId: automation.id,
          payload: {
            automationId: automation.id,
            automationName: automation.name,
            runId: run.id,
            stepId: failure.stepId,
            error: failure.error.slice(0, 500),
            recordType: run.subjectType,
            recordId: run.subjectId,
          },
        }),
      ),
  );

interface StepJob {
  orgId: string;
  attempt: number;
  payload: { runId: string; cursor?: Cursor };
}

/** Ends the run at the step its job was for, logged with why; null when it already left that step. */
const endAtStep = async (
  tx: Db,
  { attempt, payload: { runId, cursor } }: StepJob,
  error: string,
  { step: status, run: ending }: { step: 'failed' | 'skipped'; run: 'failed' | 'cancelled' },
) => {
  const run = await lockLiveRun(tx, runId);

  if (!run || (cursor && !sameCursor(run.cursor, cursor))) return null;

  const versions = await definitionsOf(tx, [run]);
  const definition = versions.get(run.automationId, run.version);
  const step = definition ? stepAt(definition.steps, run.cursor) : null;

  if (step) await logStep(tx, run, step, { status, error, attempt, startedAt: new Date() });

  await finishRun(tx, run.id, ending, { error });

  return { run, step, versions };
};

/** The step's AI employee is paused: the run ends there, which is no failure to tell anyone of. */
export const skipRun = (tx: Db, job: StepJob, reason: string) =>
  endAtStep(tx, job, reason, { step: 'skipped', run: 'cancelled' });

/** After a step's last attempt: the run fails at that step and its owner hears. */
export const failRun = async (tx: Db, job: StepJob, error: string) => {
  const ended = await endAtStep(tx, job, error, { step: 'failed', run: 'failed' });

  if (!ended) return;

  const { run, step, versions } = ended;

  const [automation] = await tx
    .select()
    .from(automations)
    .where(eq(automations.id, run.automationId))
    .limit(1);

  if (!automation) return;

  const activatedBy = versions.actorOf(run, automation.activatedBy);

  await notifyFailure(tx, run, { ...automation, activatedBy }, error);
  await publishFailure(tx, run, automation, { error, stepId: step?.id ?? null });
};

/** Continue a failed run at the step that failed. */
export const retryRun = async (tx: Db, runId: string) => {
  const [run] = await tx
    .update(automationRuns)
    .set({ status: 'running', error: null, finishedAt: null, updatedAt: sql`now()` })
    .where(and(eq(automationRuns.id, runId), eq(automationRuns.status, 'failed')))
    .returning();

  // A new time in the key: the failed attempt's job may still hold the old one.
  if (run) await queueAdvance(tx, run, run.cursor, new Date(Date.now() + 1));

  return run ?? null;
};

export const cancelRun = async (tx: Db, runId: string) => {
  const [run] = await tx
    .update(automationRuns)
    .set({
      status: 'cancelled',
      finishedAt: sql`now()`,
      waitingUntil: null,
      waitEvent: null,
      updatedAt: sql`now()`,
    })
    .where(
      and(eq(automationRuns.id, runId), inArray(automationRuns.status, ['running', 'waiting'])),
    )
    .returning();

  return run ?? null;
};
