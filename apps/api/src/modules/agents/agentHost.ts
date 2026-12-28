import { AsyncLocalStorage } from 'node:async_hooks';
import type { Harness } from '@earendil-works/pi-durable';
import { bindings } from '~/lib/platform';

/** A stored conversation: `storageKey` is `<agent>:<key>` (`storageKeyOf`). */
export interface Conversation {
  orgId: string;
  storageKey: string;
}

/** A conversation that is open here. */
export interface Running {
  orgId: string;
  harness: Harness;
  holds: number;
  watchers: number;
  idle?: NodeJS.Timeout;
  stale?: boolean;
  closing?: Promise<unknown>;
  /** When its next sleep is over, as of when somebody last looked. */
  wakesAt?: number | undefined;
  /** Ends once it has closed, its lease given back. */
  closed: Promise<unknown>;
  shouldReopen?: () => Promise<boolean>;
}

/**
 * The Durable Object that runs one conversation on Workers (`src/worker/agents/agent.ts`). Several of them
 * may share a process, so what each has open is its own.
 */
interface ObjectHost {
  conversation: Conversation;
  /** What it runs, by storage key. */
  running: Map<string, Promise<Running>>;
  /**
   * Told as the conversation opens; what it answers is called once that has closed, with when a
   * task that sleeps goes on.
   */
  opens: () => (wakesAt?: number) => void;
}

const objects = new AsyncLocalStorage<ObjectHost>();

/** The object whose work this is, its timers' and background tasks' too; none in Node. */
export const objectHost = () => objects.getStore();

/** Runs an object's work, which finds its agents with it. */
export const objectOf = ({ conversation, opens }: Pick<ObjectHost, 'conversation' | 'opens'>) => {
  const host: ObjectHost = { conversation, opens, running: new Map() };

  return {
    run: <T>(work: () => T) => objects.run(host, work),
    isOpen: () => host.running.size > 0,
  };
};

/**
 * The object to ask for a conversation, for whoever isn't it: on Workers a request, a job or the
 * agent of another conversation. Null where the caller runs it, as in Node.
 */
export const agentAway = ({ orgId, storageKey }: Conversation) => {
  const here = objectHost()?.conversation;

  if (here?.orgId === orgId && here.storageKey === storageKey) return null;

  return bindings().agentObject?.({ orgId, storageKey }) ?? null;
};
