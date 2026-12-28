import type { DurableObjectState } from 'cloudflare:workers';
import { logger } from '~/logger';
import type { Conversation } from '~/modules/agents/agentHost';
import { TICK_MS, tickWatch } from '../tick';

interface Ticks {
  conversation: Conversation;
  storage: DurableObjectState['storage'];
  /** Another copy runs instead: this one ends. */
  end: () => void;
}

const log = logger.child({ component: 'agents' });

/** The alarms that keep an agent's object running while its conversation is open. */
export const agentTicks = ({ conversation, storage, end }: Ticks) => {
  /** Notices that it ticks no more. */
  const nextTick = tickWatch();
  /** Another copy runs instead: the alarm and the doorbell are that one's. */
  let isReplaced = false;
  /** Whether a call from outside asked for a tick at once (`ask`). */
  let isAsked = false;

  const setAlarm = (at: number | undefined) => {
    if (isReplaced) return;

    (at === undefined ? storage.deleteAlarm() : storage.setAlarm(at)).catch((error: unknown) => {
      log.error({ err: error, ...conversation }, 'agents: could not set an alarm');
    });
  };

  return {
    isReplaced: () => isReplaced,
    opens: () => setAlarm(Date.now()),
    /** None follows but the one a sleeping task needs. */
    hasClosed: (wakesAt: number | undefined) => {
      nextTick.stop();
      setAlarm(wakesAt);
    },
    /**
     * A call from outside has it tick at once. Cloudflare allows 16 calls in a chain and counts this
     * object's own from the newest one it got: an agent whose tool calls back here would put its
     * next calls deeper each time. An alarm starts a new chain.
     */
    ask: () => {
      isAsked = true;

      return storage.setAlarm(Date.now());
    },
    begins: () => {
      nextTick.stop();
      isReplaced = false;
      isAsked = false;
    },
    /** The next one follows. Without it Cloudflare runs another copy, and this one ends by itself. */
    goesOn: () => {
      nextTick.waitFor(() => {
        isReplaced = true;
        end();
      });

      return storage.setAlarm(isAsked ? Date.now() : Date.now() + TICK_MS);
    },
  };
};
