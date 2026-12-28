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

  let before = Promise.resolve();

  /** One at a time, so that the last one counts. */
  const setAlarm = (at: number | undefined) => {
    const set = before.then(() =>
      at === undefined ? storage.deleteAlarm() : storage.setAlarm(at),
    );

    before = set.catch(() => {});

    return set;
  };

  /** The same, for whoever waits for nothing. */
  const setSoon = (at: number | undefined) => {
    if (isReplaced) return;

    setAlarm(at).catch((error: unknown) => {
      log.error({ err: error, ...conversation }, 'agents: could not set an alarm');
    });
  };

  return {
    isReplaced: () => isReplaced,
    opens: () => setSoon(Date.now()),
    /** None follows but the one a sleeping task needs. */
    hasClosed: (wakesAt: number | undefined) => {
      nextTick.stop();
      setSoon(wakesAt);
    },
    /**
     * A call from outside has it tick at once. Cloudflare allows 16 calls in a chain and counts this
     * object's own from the newest one it got: an agent whose tool calls back here would put its
     * next calls deeper each time. An alarm starts a new chain. One that comes here says too that no
     * other copy runs instead, whatever `goesOn` took from a late alarm.
     */
    ask: () => {
      isAsked = true;

      return setAlarm(Date.now());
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

      return setAlarm(isAsked ? Date.now() : Date.now() + TICK_MS);
    },
  };
};
