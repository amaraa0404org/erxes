import type { InputSubmissionDraft } from '@earendil-works/pi-durable';
import { assistantThreads, type Db, enterScope, newId, withOrg } from '@erxes/core-db';
import { fail } from '~/http/errors';
import { afterAnswer } from '~/lib/afterAnswer';
import { logger } from '~/logger';
import { askAgentRun } from '~/modules/agents/agentRun';
import { stopAgent } from '~/modules/agents/host';
import { employeeLink } from '~/modules/agents/links';
import { refuseRun } from '~/modules/agents/usage';
import { modelKey, withServedModel } from './connections.service';
import { ASSISTANT_AGENT } from './names';
import { agentCaller, teamAgentOf } from './teamAgent';
import { noteMessage } from './threadMembers.service';
import { madeArtifacts } from './tools/createArtifact';

const log = logger.child({ component: 'assistant' });

/** By its name: a job asks for the answer, and may run where no agent does. */
const ASSISTANT = { name: ASSISTANT_AGENT };

const stopReply = (orgId: string, threadId: string) => {
  afterAnswer(
    stopAgent(ASSISTANT, { orgId, key: threadId }).catch((error: unknown) => {
      log.warn({ err: error, threadId }, 'assistant: could not stop an AI employee');
    }),
  );
};

export const askTeamAgent = async (
  orgId: string,
  memberId: string,
  task: {
    agentId: string;
    title: string;
    content: string;
    entry: InputSubmissionDraft['entry'];
    check?: (tx: Db) => Promise<unknown>;
    threadId?: string | undefined;
    background?: boolean;
    /** The member sends it in a chat the team shares, which counts it as theirs. */
    fromMember?: boolean;
    /** Names the run: asked again with the same key, it waits for that run instead of a new one. */
    runKey?: string;
    /** Aborts when whoever waits for the answer is stopped: the reply stops too. */
    signal?: AbortSignal | undefined;
  },
) => {
  const assistant = await agentCaller(orgId, task.agentId, memberId);

  if (!assistant) throw fail('UNAUTHORIZED', 'The AI employee or its member is not active');

  const inScope = <T>(work: (tx: Db) => Promise<T>) =>
    enterScope(assistant, orgId, () => withOrg(orgId, work));

  const agent = (await inScope((tx) => teamAgentOf(tx, task.agentId)))?.agent;

  if (agent) await refuseRun(orgId, { ...agent, inTeam: true });

  const key = await withServedModel(
    await inScope(async (tx) => {
      await task.check?.(tx);

      return modelKey(tx, {
        provider: agent?.provider ?? undefined,
        model: agent?.model ?? undefined,
      });
    }),
  );

  const threadId = task.threadId ?? task.runKey ?? newId();

  await withOrg(orgId, async (tx) => {
    if (!task.threadId)
      await tx
        .insert(assistantThreads)
        .values({
          id: threadId,
          userId: memberId,
          actsAs: task.agentId,
          title: task.title,
          background: task.background ?? false,
        })
        .onConflictDoNothing({ target: assistantThreads.id });

    if (task.fromMember) await noteMessage(tx, threadId, memberId);
  });

  const stop = () => stopReply(orgId, threadId);

  task.signal?.addEventListener('abort', stop, { once: true });

  const { reply, run } = await askAgentRun(
    ASSISTANT,
    { orgId, key: threadId },
    {
      type: 'input',
      content: task.content,
      entry: task.entry,
      ...(task.runKey ? { requestId: task.runKey } : {}),
    },
    { model: { provider: key.provider, modelId: key.model }, thinkingLevel: 'off' },
  ).finally(() => task.signal?.removeEventListener('abort', stop));

  return {
    answer: reply.answer,
    artifacts: madeArtifacts(run),
    threadId,
    permissions: assistant.permissions,
    link: agent
      ? employeeLink(agent.id, { thread: threadId })
      : `/assistant?thread=${encodeURIComponent(threadId)}`,
  };
};
