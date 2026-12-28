import { holdRequestPool, ownConnections } from '@erxes/core-db';
import type { DurableObjectState } from 'cloudflare:workers';
import { withoutValues } from '@erxes/plugin-sdk/logger';
import { logger } from '~/logger';
import { type Conversation, objectOf } from '~/modules/agents/agentHost';
import { submitMessage } from '~/modules/agents/agentRun';
import { closeAgents, closeHere, hearResync, hearSignal, stopHere } from '~/modules/agents/host';
import { recoverAgent } from '~/modules/agents/recovery';
import { registerAgents } from '~/modules/agents/registerAgents';
import { watchHere } from '~/modules/agents/watch';
import type { LiveSignal } from '~/modules/live/signals';
import type { Heard } from '~/modules/live/stream';
import { prepareCore } from '../bindCore';
import { requestDb } from '../tunnel';
import { agentTicks } from './agentTicks';
import { registration } from './registration';

/** One conversation's: its writes go one at a time, and its tools read beside them. */
const CONNECTIONS = 4;

const log = logger.child({ component: 'agents' });

registerAgents();

/**
 * What an `Agent` does, loaded with core's modules by its first call. Everything here is this
 * object's own: others may run in the same process.
 */
export const agentWork = (conversation: Conversation, storage: DurableObjectState['storage']) => {
  const connections = ownConnections({
    ...requestDb('erxes-agent'),
    poolMax: CONNECTIONS,
  });

  const ticks = agentTicks({ conversation, storage, end: () => later(closeAgents) });

  const host = objectOf({
    conversation,
    opens: () => {
      const letGo = holdRequestPool();

      ticks.opens();
      registered.opens();

      return (wakesAt) => {
        ticks.hasClosed(wakesAt);

        if (!ticks.isReplaced()) registered.hasClosed();

        letGo().catch((error: unknown) => {
          log.warn({ err: error, ...conversation }, 'agents: could not end its connections');
        });
      };
    },
  });

  /** Runs `work` as this object, on its connections. */
  const run = async <T>(work: () => T | Promise<T>) => {
    try {
      return await connections.run(() =>
        host.run(async () => {
          await prepareCore();

          return work();
        }),
      );
    } catch (error) {
      // Cloudflare stores what a call throws.
      throw withoutValues(error);
    }
  };

  const later = (work: () => unknown) => {
    run(work).catch((error: unknown) => {
      log.error({ err: error, ...conversation }, 'agents: could not do what was announced');
    });
  };

  const registered = registration({
    conversation,
    isOpen: host.isOpen,
    heard: ({ mode, missed }) => {
      // Until the doorbell listens again nobody knows what is said; then every agent begins again.
      if (mode === 'live')
        later(() => {
          if (missed) missed.forEach(hearSignal);
          else hearResync();
        });
    },
  });

  /** Runs `work` for a call from outside. */
  const answer = async <T>(work: () => T | Promise<T>) => {
    await ticks.ask();

    return run(work);
  };

  /** Has the open conversation do what the doorbell tells; without one the doorbell need tell no more. */
  const hear = async (work: () => void) => {
    if (host.isOpen()) await run(work);

    const active = host.isOpen() ? 1 : 0;

    if (!active) registered.isDropped();

    return { active };
  };

  return {
    /** Keeps the conversation running, and goes on with what a restart cut off. */
    tick: async () => {
      ticks.begins();

      if (!host.isOpen()) await run(() => recoverAgent(conversation));

      // Closing has set the next alarm, if there is to be one.
      if (!host.isOpen()) return;

      registered.update();
      await ticks.goesOn();
    },
    isOpen: host.isOpen,
    submitMessage: (...args: Parameters<typeof submitMessage>) =>
      answer(() => submitMessage(...args)),
    watch: (asked: unknown, signal: AbortSignal) => answer(() => watchHere(asked, signal)),
    stop: () => answer(() => stopHere(conversation.storageKey)),
    close: () => run(() => closeHere(conversation.storageKey)),
    tell: (signals: LiveSignal[]) => hear(() => signals.forEach(hearSignal)),
    beginAgain: ({ mode }: Heard) => hear(mode === 'live' ? hearResync : () => {}),
  };
};

export type AgentWork = ReturnType<typeof agentWork>;
