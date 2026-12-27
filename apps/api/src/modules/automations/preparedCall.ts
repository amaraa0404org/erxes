import { type automations, type Db, enterScope } from '@erxes/core-db';
import type { AutomationStep } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { type CallContext, text } from './actions/context';
import { actionSender } from './actions/sender';
import { type AiStep, aiGoal, askEmployee } from './aiStep';
import { type Cursor, enterArm, nextCursor } from './cursor';
import { type DecideStep, decide, decisionOutput } from './decide';
import { rememberActionOutput, rememberStepOutput } from './eventData';
import { type automationMember, type RunContext, type RunRow, subjectRefOf } from './runs';
import { renderActionInput, renderWords } from './stepInput';

/** A step that calls another system, ready to run outside a transaction. */
export interface PreparedCall {
  step: AutomationStep;
  input: unknown;
  call(): Promise<{ output: unknown; next: Cursor | null }>;
  remember?(tx: Db, output: unknown): Promise<void>;
  /** The message of an error of this call a retry can't fix, besides `finalError`'s. */
  finalError?(error: unknown): string | null;
}

export interface CallSetup {
  jobId: string;
  orgId: string;
  run: RunRow;
  automation: typeof automations.$inferSelect;
  steps: AutomationStep[];
  context: RunContext;
  member: Awaited<ReturnType<typeof automationMember>>;
}

const prepareAction = async (
  tx: Db,
  { orgId, run, automation, steps, context, member }: CallSetup,
  step: Extract<AutomationStep, { type: 'action' }>,
): Promise<PreparedCall> => {
  const { fields, send, learns } = await actionSender(tx, step.action);
  const { input } = await renderActionInput(tx, step, { context, steps }, fields);

  const ctx: CallContext = {
    orgId,
    automation: { id: automation.id, name: automation.name },
    run: { id: run.id, depth: run.depth },
    step: { id: step.id },
    subject: subjectRefOf(run),
    input,
    context,
  };

  return {
    step,
    input,
    call: async () => ({
      output: await enterScope(member, orgId, () => send(ctx)),
      next: nextCursor(steps, run.cursor),
    }),
    async remember(rememberTx, output) {
      await rememberStepOutput(rememberTx, automation.id, step, output);

      if (learns) await rememberActionOutput(rememberTx, step.action, output);
    },
  };
};

const prepareDecision = async (
  tx: Db,
  { orgId, run, steps, context, member }: CallSetup,
  step: DecideStep,
): Promise<PreparedCall> => {
  const words = { question: step.question, state: step.state };
  const filled = await renderWords(tx, words, { context, steps });

  const asked = {
    question: text(filled.question) ?? '',
    state: text(filled.state) || JSON.stringify({ subject: context.subject, event: context.event }),
  };

  return {
    step,
    input: asked,
    call: async () => {
      const decision = await enterScope(member, orgId, () => decide(orgId, step, asked));
      const { arm, output } = decisionOutput(step, decision);

      return { output, next: enterArm(steps, run.cursor, arm) };
    },
  };
};

const prepareAi = async (
  tx: Db,
  { jobId, orgId, run, automation, steps, context, member }: CallSetup,
  step: AiStep,
): Promise<PreparedCall> => {
  const goal = await aiGoal(tx, step, { context, steps });
  const workflow = { id: automation.id, name: automation.name };

  return {
    step,
    input: { agentId: step.agentId, goal },
    call: async () => ({
      output: await enterScope(member, orgId, () =>
        askEmployee(orgId, workflow, step, goal, context, jobId),
      ),
      next: nextCursor(steps, run.cursor),
    }),
    // The run's own answer: asking it again gives the same.
    finalError: (error) => (error instanceof ORPCError ? error.message : null),
  };
};

type CallStep = Extract<AutomationStep, { type: 'action' | 'decide' | 'ai' }>;

export const calls = (step: AutomationStep): step is CallStep =>
  step.type === 'action' || step.type === 'decide' || step.type === 'ai';

/** Renders the step's input and finds what sends it. */
export const prepareStep = (tx: Db, setup: CallSetup, step: CallStep) => {
  if (step.type === 'decide') return prepareDecision(tx, setup, step);

  if (step.type === 'ai') return prepareAi(tx, setup, step);

  return prepareAction(tx, setup, step);
};
