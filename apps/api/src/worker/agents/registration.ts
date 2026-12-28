import { setTimeout as sleep } from 'node:timers/promises';
import { env } from 'cloudflare:workers';
import { logger } from '~/logger';
import type { Conversation } from '~/modules/agents/agentHost';
import type { Watched } from '../live/rooms';
import { objectNamed } from '../objects';
import { keysOfAgent, roomOfAgent } from './agentRooms';

interface Registration {
  conversation: Conversation;
  isOpen: () => boolean;
  /** Hears what the doorbell knows once it tells this agent what is announced. */
  heard: (watched: Watched) => void;
}

/** How long the doorbell still tells an agent that closed: one that opens anew at once missed nothing. */
const LINGER_MS = 1000;

/** How long the doorbell may take to answer: one that hangs is asked again at the next tick. */
const ANSWER_MS = 10_000;

const log = logger.child({ component: 'agents' });

const doorbell = () => objectNamed(env.DOORBELL, 'doorbell', env.CORE_LOCATION);

const inTime = <T>(answer: Promise<T>) =>
  Promise.race([
    answer,
    sleep(ANSWER_MS).then(() => {
      throw new Error('the doorbell did not answer in time');
    }),
  ]);

/**
 * Has the doorbell tell an agent what is announced while its conversation is open. No agent waits
 * for it: one the doorbell doesn't know goes on, and asks again at its next tick.
 */
export const registration = ({ conversation, isOpen, heard }: Registration) => {
  const room = roomOfAgent(conversation);
  let isRegistered = false;
  /** Rises when the doorbell drops this agent (`isDropped`), which may cross with an answer of its. */
  let drops = 0;
  let openedAt = 0;
  let before = Promise.resolve();

  const follow = async () => {
    if (isOpen() === isRegistered) return;

    if (isRegistered) {
      isRegistered = false;
      await inTime(doorbell().unwatchRoom(room));

      return;
    }

    const asked = drops;

    const watched = await inTime(
      doorbell().watchRoom(room, keysOfAgent(conversation), { since: openedAt, run: null }),
    );

    isRegistered = drops === asked;
    heard(watched);
  };

  /** Tells the doorbell whether the conversation is open, once it knows what it was told before. */
  const update = () => {
    before = before.then(follow).catch((error: unknown) => {
      log.warn({ err: error, room }, 'agents: could not tell the doorbell what is open');
    });
  };

  return {
    opens: () => {
      openedAt = Date.now();
      update();
    },
    hasClosed: () => {
      setTimeout(update, LINGER_MS);
    },
    /** The doorbell heard that nothing is open here: it tells this agent nothing more. */
    isDropped: () => {
      drops += 1;
      isRegistered = false;
    },
    update,
  };
};
