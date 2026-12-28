import type { ConversationId } from '@earendil-works/pi-durable';
import type { AgentScope } from './agent';
import type { submitMessage } from './agentRun';

/** Which conversation to follow: an agent's own, or one of its sub-agents'. */
export interface WatchRequest {
  agent: string;
  scope: AgentScope;
  conversationId: ConversationId;
}

/**
 * What others ask of the Durable Object that runs a conversation on Workers (`Agent`,
 * `src/worker/agents/agent.ts`). `stop` and `close` do nothing while it isn't open.
 */
export interface AgentObject {
  submitMessage: typeof submitMessage;
  /** Stops the root conversation's run. */
  stop: () => Promise<void>;
  /** Closes it, at work or not. */
  close: () => Promise<void>;
  /** Has it go on with the tasks it has left, and answers at once. */
  resume: () => Promise<void>;
  /** `watchHere`'s answer (`./watch.ts`). */
  watch: (watched: WatchRequest, signal: AbortSignal) => Promise<Response>;
}
