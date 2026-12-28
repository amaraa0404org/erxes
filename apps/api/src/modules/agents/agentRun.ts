import { setTimeout as sleep } from 'node:timers/promises';
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type {
  AgentChange,
  EntryRecord,
  InputSubmissionDraft,
  SettledSubmissionRecord,
} from '@earendil-works/pi-durable';
import { newId, withOrg } from '@erxes/core-db';
import { ORPCError } from '@orpc/server';
import { config } from '~/config';
import { fail, passedError } from '~/http/errors';
import { fixedWindow } from '~/http/rateLimit';
import { bindings } from '~/lib/platform';
import { serverState } from '~/lib/serverState';
import { requireOpen } from '~/modules/plans/standing';
import type { Agent, AgentScope, NamedAgent } from './agent';
import { runEntries, shownBlocks } from './blocks';
import { isAtWork, runsElsewhere, withHarness } from './host';
import { agentNamed } from './names';
import { storageKeyOf } from './openHarness';
import { handOffOf, modelOf, replyOf, runFailureText, whenUnanswered } from './runs';
import { StorageBusy } from './storage';

let runCount: ReturnType<typeof fixedWindow> | undefined;

/** Counts a run against the organisation's runs a minute across every server; 429 past the limit. */
const countRun = async (orgId: string) => {
  runCount ??= fixedWindow({ windowSeconds: 60, max: config.agents.runsPerMinute });

  const retryAfter = await runCount(`agent-runs:${orgId}`);

  if (retryAfter !== null) {
    throw fail(
      'TOO_MANY_REQUESTS',
      `The organisation started too many agent runs: try again in ${retryAfter} seconds`,
    );
  }
};

/** What a run may change of its agent: plain data, which one server can hand to another. */
type Change = Pick<AgentChange, 'model' | 'thinkingLevel'>;

/** A message for an agent. Sent again with its `requestId`, it is the same message, not another. */
interface AgentMessage {
  agent: string;
  scope: AgentScope;
  input: InputSubmissionDraft & { requestId: string };
  change?: Change;
}

/** How a message ended, with its run's entries when it was answered. */
interface Outcome {
  settled: SettledSubmissionRecord;
  run: EntryRecord[];
}

/** Hands a message to the server that holds its conversation; null when that let go of it. */
export type HandMessage = (
  message: AgentMessage,
  waits: boolean,
) => Promise<{ outcome: Outcome | null } | null>;

/** Submits the message to this server's harness and, when the caller `waits`, answers how it ended. */
const submitOwn = (agent: Agent, { scope, input, change }: AgentMessage, waits: boolean) =>
  withHarness(agent, scope, async (harness): Promise<Outcome | null> => {
    const root = await harness.root(BACKGROUND_CONTEXT);

    if (change) await root.configure(change, BACKGROUND_CONTEXT);

    const submission = await root.submit(input, BACKGROUND_CONTEXT);

    if (!waits) return null;

    const settled = await submission.wait(BACKGROUND_CONTEXT);

    const run =
      settled.type === 'input' && settled.status === 'done' && settled.entry !== undefined
        ? await runEntries(root, settled.entry, settled.answer)
        : [];

    return { settled, run: [...run] };
  });

/** `submitOwn`. The agent hears of a run without an answer that nobody waits for (`failed`). */
const submitHere = async (agent: Agent, message: AgentMessage, waits: boolean) => {
  const outcome = await submitOwn(agent, message, waits);
  const { failed } = agent;

  if (!waits && failed) {
    const { agent: name, scope, input } = message;

    whenUnanswered(
      submitOwn(agent, { agent: name, scope, input }, true).then((ended) => ended?.settled),
      { orgId: scope.orgId, storageKey: storageKeyOf(agent, scope.key) },
      (reason, usage) => failed(scope, reason, usage),
    );
  }

  return outcome;
};

/** A message from a server that couldn't open its conversation: this one takes it while an agent works there. */
export const takeMessage: HandMessage = async (message, waits) => {
  const agent = agentNamed(message.agent);

  return (await isAtWork(storageKeyOf(agent, message.scope.key)))
    ? { outcome: await submitHere(agent, message, waits) }
    : null;
};

/** How often, and how far apart, a conversation another server just let go of is tried. */
const TRIES = 5;

const TRY_AGAIN_MS = 200;

/** How many callers wait here for an answer another server's agent writes. */
const waiting = serverState(() => ({ count: 0 }));

export const awaitsAgents = () => waiting().count > 0;

const handTo = async (hand: HandMessage, message: AgentMessage, waits: boolean) => {
  const callers = waiting();

  callers.count += 1;

  try {
    return await hand(message, waits);
  } finally {
    callers.count -= 1;
  }
};

/** Submits the message here, or on the server whose agent works in its conversation now. */
const submitNear = async (
  agent: Agent,
  message: AgentMessage,
  waits: boolean,
  tries = TRIES,
): Promise<Outcome | null> => {
  try {
    return await submitHere(agent, message, waits);
  } catch (error) {
    const hand =
      error instanceof StorageBusy && error.owner !== null
        ? bindings().agentServer?.(error.owner)
        : null;

    if (!hand || tries <= 1) throw error;

    const taken = await handTo(hand, message, waits);

    if (taken) return taken.outcome;
  }

  await sleep(TRY_AGAIN_MS);

  return submitNear(agent, message, waits, tries - 1);
};

/** What `submitMessage` answers. An error loses its kind on its way to a Worker's request. */
export type Submitted =
  | { outcome: Outcome | null }
  | { busy: string }
  | { refused: ReturnType<ORPCError<string, unknown>['toJSON']> };

/** Submits a message for a Worker's request, which runs no agents itself. */
export const submitMessage = async (message: AgentMessage, waits: boolean): Promise<Submitted> => {
  try {
    return { outcome: await submitNear(agentNamed(message.agent), message, waits) };
  } catch (error) {
    if (error instanceof StorageBusy) return { busy: error.message };

    if (error instanceof ORPCError) return { refused: error.toJSON() };

    throw error;
  }
};

const submitFar = async (message: AgentMessage, waits: boolean) => {
  const submitted = await bindings().submitMessage?.(message, waits);

  if (!submitted) throw new Error('no server runs agents for this one');

  if ('busy' in submitted) throw new StorageBusy(submitted.busy);

  if ('refused' in submitted) throw passedError(submitted.refused);

  return submitted.outcome;
};

/**
 * Submits the message where its conversation is, so one during an answer waits its turn there.
 * Rejects with `StorageBusy` when that server can't be reached.
 */
const submit = (message: AgentMessage, waits: boolean) =>
  runsElsewhere()
    ? submitFar(message, waits)
    : submitNear(agentNamed(message.agent), message, waits);

const answered = async (message: AgentMessage) => {
  const outcome = await submit(message, true);

  if (!outcome) throw new Error('a message ended without an outcome');

  return outcome;
};

const messageFor = (
  agent: NamedAgent,
  scope: AgentScope,
  { requestId = newId(), ...input }: InputSubmissionDraft,
  change?: Change,
): AgentMessage => ({
  agent: agent.name,
  scope,
  input: { ...input, requestId },
  ...(change ? { change } : {}),
});

/**
 * Starts a run in the root conversation by submitting `input`, counted (`countRun`), after `change`
 * is applied to its agent. `wait` answers how it ended.
 */
export const startRun = async (
  agent: NamedAgent,
  scope: AgentScope,
  input: InputSubmissionDraft,
  change?: Change,
) => {
  await countRun(scope.orgId);

  const message = messageFor(agent, scope, input, change);

  await submit(message, false);

  return {
    wait: async () => (await answered(messageFor(agent, scope, message.input))).settled,
  };
};

/**
 * Sends `input` as `startRun` does and waits for the answer, with the model that gave it, why it
 * handed off and the run's entries; 502 `AGENT_RUN_FAILED` says why it gave none.
 */
export const askAgentRun = async (
  agent: NamedAgent,
  scope: AgentScope,
  input: InputSubmissionDraft,
  change?: Change,
) => {
  await countRun(scope.orgId);

  const { settled, run } = await answered(messageFor(agent, scope, input, change));

  if (settled.status !== 'done') {
    await withOrg(scope.orgId, requireOpen);
    throw fail('AGENT_RUN_FAILED', runFailureText(settled.reason, settled.detail));
  }

  const answer = settled.type === 'input' ? replyOf(run, settled.answer) : '';

  if (!answer) {
    throw fail('AGENT_RUN_FAILED', 'It ended its turn without a word to the customer.');
  }

  return {
    reply: {
      answer,
      blocks: shownBlocks(run),
      model: modelOf(run) ?? '',
      handedOff: handOffOf(run)?.reason ?? null,
    },
    run,
  };
};

/** `askAgentRun`'s answer, with what the agent showed, the model and why it handed off. */
export const askAgent = (
  agent: NamedAgent,
  scope: AgentScope,
  input: InputSubmissionDraft,
  change?: Change,
) => askAgentRun(agent, scope, input, change).then(({ reply }) => reply);
