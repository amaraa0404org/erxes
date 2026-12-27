import { automationRuns, automationRunSteps, automations, type Db, withOrg } from '@erxes/core-db';
import { ORPCError } from '@orpc/server';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { AGENT_JOB, defineJob } from '~/modules/jobs/jobs';
import type { AutomationStep, JobRetry } from '@erxes/core-contract';
import { coreAction } from './actions/catalog';
import { automationChecker } from './conditionCheck';
import { sameCursor, stepAt } from './cursor';
import { calls, type CallSetup, type PreparedCall, prepareStep } from './preparedCall';
import {
  ADVANCE_QUEUE,
  automationMember,
  continueAfter,
  definitionsOf,
  failRun,
  finishRun,
  lockLiveRun,
  queueAdvance,
  RunPayload,
  type RunRow,
  skipRun,
} from './runs';
import { subjectOf } from './subjects';
import { armConditions, finalError, isMissed, missed, runStep } from './steps';

/** A run that loops through steps (branches can't, but be safe) stops after this many. */
const MAX_STEPS_PER_RUN = 500;

/** 5 attempts, 30 s first, each wait about twice the last, up to an hour. */
const RETRY = { attempts: 5, delay: 30, maxDelay: 3600 };

/** The run's automation as who it acts for, its version's definition and the step at its cursor; else the run ends. */
const loadStep = async (tx: Db, run: RunRow) => {
  const [row] = await tx
    .select()
    .from(automations)
    .where(eq(automations.id, run.automationId))
    .limit(1);

  const versions = await definitionsOf(tx, [run]);
  const definition = versions.get(run.automationId, run.version);
  const automation = row && { ...row, activatedBy: versions.actorOf(run, row.activatedBy) };

  if (!automation || !definition) {
    await finishRun(tx, run.id, 'failed', { error: 'The automation or its version is gone' });

    return null;
  }

  const step = stepAt(definition.steps, run.cursor);

  if (!step) {
    await finishRun(tx, run.id, 'succeeded');

    return null;
  }

  return { automation, steps: definition.steps, goal: definition.goal, step };
};

const stepCount = async (tx: Db, runId: string) => {
  const [row] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(automationRunSteps)
    .where(eq(automationRunSteps.runId, runId));

  return row?.count ?? 0;
};

const CallPayload = RunPayload.extend({ cursor: z.array(z.union([z.number(), z.string()])) });

/**
 * An action step that calls another system (a plugin's action, a webhook).
 * The call runs outside any transaction, so a slow remote holds no database
 * connection or row lock; then a short transaction records the answer and
 * moves the run on, unless it was cancelled or moved meanwhile. A retry sends
 * the same `Idempotency-Key`, so the remote does the work once. A slow action's call
 * (`slowCallJob`) may take ten minutes and is never retried; an AI employee's (`aiCallJob`) is, as a
 * retry waits for the run the first try started.
 */
const callStep = async (job: {
  id: string;
  orgId: string;
  payload: z.output<typeof CallPayload>;
  attempt: number;
}) => {
  const startedAt = new Date();
  const prepared = await withOrg(job.orgId, (tx) => prepareCall(tx, job));

  if (!prepared) return;

  const answer = await prepared.call().catch((error: unknown) => {
    if (error instanceof ORPCError && error.code === 'AGENT_PAUSED')
      return { end: skipRun, reason: error.message };

    const final = prepared.finalError?.(error) ?? finalError(error);

    if (!final) throw error;

    return { end: failRun, reason: final };
  });

  if ('end' in answer) {
    await withOrg(job.orgId, async (tx) => {
      await answer.end(tx, job, answer.reason);
    });

    return;
  }

  const { output, next } = answer;

  await withOrg(job.orgId, async (tx) => {
    await prepared.remember?.(tx, output);

    const run = await lockLiveRun(tx, job.payload.runId);

    if (run?.status !== 'running' || !sameCursor(run.cursor, job.payload.cursor)) return;

    const subject = await subjectOf(tx, run.subjectType, run.subjectId);

    await continueAfter(
      tx,
      run,
      prepared.step,
      { ...run.context, subject },
      { input: prepared.input, output, next, attempt: job.attempt, startedAt },
    );
  });
};

const callJobOn = (
  queue: string,
  options: { timeoutSeconds: number; retry: JobRetry; concurrency?: number },
) =>
  defineJob({
    queue,
    payload: CallPayload,
    ...options,
    handle: callStep,
    onDead: (job, error, tx) => failRun(tx, job, error),
  });

export const callJob = callJobOn('automation.call', { timeoutSeconds: 120, retry: RETRY });

export const slowCallJob = callJobOn('automation.call.slow', {
  timeoutSeconds: 600,
  retry: { ...RETRY, attempts: 1 },
});

export const aiCallJob = callJobOn('automation.call.ai', AGENT_JOB);

const callJobFor = (step: AutomationStep) => {
  if (step.type === 'ai') return aiCallJob;

  const action = step.type === 'action' ? coreAction(step.action) : undefined;

  return action !== undefined && 'call' in action && action.slow === true ? slowCallJob : callJob;
};

/** What a call needs, read in a short transaction; null when the run moved on. */
const prepareCall = async (
  tx: Db,
  {
    id,
    orgId,
    payload,
    attempt,
  }: { id: string; orgId: string; payload: z.output<typeof CallPayload>; attempt: number },
): Promise<PreparedCall | null> => {
  const run = await lockLiveRun(tx, payload.runId);

  if (run?.status !== 'running' || !sameCursor(run.cursor, payload.cursor)) return null;

  const loaded = await loadStep(tx, run);

  if (!loaded || !calls(loaded.step)) return null;

  const { automation, steps } = loaded;
  const step = loaded.step;

  const context = {
    ...run.context,
    subject: await subjectOf(tx, run.subjectType, run.subjectId),
  };

  if (isMissed(step)) {
    const entry = { ...missed({ steps, run }), attempt, startedAt: new Date() };

    await continueAfter(tx, run, step, context, entry);

    return null;
  }

  const setup: CallSetup = {
    jobId: id,
    orgId,
    run,
    automation,
    steps,
    context,
    member: await automationMember(orgId, automation.activatedBy),
  };

  return prepareStep(tx, setup, step);
};

/**
 * One step of a run, in the organisation's transaction together with the
 * run's progress and the next step's job: a step is never half done. A step
 * that throws rolls back and the job retries; after the last attempt the run
 * fails at that step, or at once when no retry can help. Before each step the goal is checked: met, the record
 * leaves. Steps that call other systems hand over to `callJob`.
 */
export const advanceJob = defineJob({
  queue: ADVANCE_QUEUE,
  payload: RunPayload,
  atomic: true,
  timeoutSeconds: 120,
  retry: RETRY,
  async handle(job, tx) {
    const run = await lockLiveRun(tx, job.payload.runId);
    const loaded = run ? await loadStep(tx, run) : null;

    if (!run || !loaded) return;

    if ((await stepCount(tx, run.id)) >= MAX_STEPS_PER_RUN) {
      await failRun(tx, job, `Stopped after ${MAX_STEPS_PER_RUN} steps`);

      return;
    }

    const { automation, steps, goal, step } = loaded;
    const subject = await subjectOf(tx, run.subjectType, run.subjectId);
    const context = { ...run.context, subject };

    const ref =
      run.subjectType && run.subjectId ? { type: run.subjectType, id: run.subjectId } : null;

    // The goal and the step's own conditions, in one check.
    const [goalMet, ...arms] = await automationChecker(tx, automation).check(ref, [
      { group: goal, context },
      ...armConditions(step).map((group) => ({ group, context })),
    ]);

    if (goal && goalMet) {
      await finishRun(tx, run.id, 'succeeded', { goal: true, context });

      return;
    }

    const startedAt = new Date();
    const outcome = await runStep({ tx, run, automation, steps, context, arms }, step);

    if (outcome.kind === 'failed') {
      await failRun(tx, job, outcome.error);

      return;
    }

    if (outcome.kind === 'call') {
      // Keyed by this job: its retries queue one call, a later retry of the run a new one.
      await callJobFor(step).enqueue(tx, {
        orgId: run.orgId,
        payload: { runId: run.id, cursor: run.cursor },
        dedupeKey: `call:${job.id}`,
      });

      return;
    }

    if (outcome.kind === 'wait') {
      await tx
        .update(automationRuns)
        .set({
          status: 'waiting',
          waitingUntil: outcome.until,
          waitEvent: outcome.event,
          context,
          updatedAt: sql`now()`,
        })
        .where(eq(automationRuns.id, run.id));
      await queueAdvance(tx, run, run.cursor, outcome.until);

      return;
    }

    // Actions may have changed the subject: later steps see it as it is now.
    const after =
      step.type === 'action'
        ? { ...context, subject: await subjectOf(tx, run.subjectType, run.subjectId) }
        : context;

    await continueAfter(tx, run, step, after, { ...outcome, attempt: job.attempt, startedAt });
  },
  onDead: (job, error, tx) => failRun(tx, job, error),
});
