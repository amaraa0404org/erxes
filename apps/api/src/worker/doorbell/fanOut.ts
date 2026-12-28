import type { DurableObjectState } from 'cloudflare:workers';
import { type Known, MARGIN_MS, recentSignals } from '~/modules/live/recent';
import { parseSignal } from '~/modules/live/signals';
import type { Heard } from '~/modules/live/stream';
import { type AgentRoom, isFor, objectOfRoom } from '../agents/agentRooms';
import type { Calls } from '../calls';
import { keysOfSignal, type Watched } from '../live/rooms';
import { log } from './log';
import { roomIndex } from './roomIndex';
import { MAX_AT_ONCE, roomQueues } from './roomQueues';

interface FanOut {
  storage: DurableObjectState['storage']['kv'];
  roomNamed: (name: string) => AgentRoom;
  calls: Pick<Calls, 'take'>;
}

/** A call to a room has no attempt to end: only the doorbell's own end refuses it. */
const always = new AbortController().signal;

/**
 * Passes on what `core_live` announces to the rooms that hear of it (`Live`), an open agent being one
 * too (`Agent`), and to no other: a signal nobody listens for costs no call.
 */
export const fanOut = ({ storage, roomNamed, calls }: FanOut) => {
  const rooms = roomIndex(storage);
  const recent = recentSignals();
  let isListening = false;
  /** Changes each time it begins to listen: what was said before that was missed. */
  let run: string = crypto.randomUUID();
  let count = 0;

  const now = (): Heard => ({ mode: isListening ? 'live' : 'polling', at: Date.now(), run });

  const queues = roomQueues(async (name, told) => {
    await calls.take(always);

    const turn = rooms.turnOf(name);

    if (turn === undefined) return;

    const room = roomNamed(name);
    const { active } = await (told ? room.tell(told) : room.beginAgain(now()));

    // Unless somebody came since.
    if (active === 0 && rooms.turnOf(name) === turn) rooms.remove(name);
  });

  /** What a browser that comes to this room missed; null when nobody can say. */
  const missedBy = (name: string, keys: string[], { since, run: heard }: Known) => {
    if (heard !== null && heard !== run) return null;

    // It may have been in the room when that couldn't be told.
    if (since <= queues.behindUntil(name) + MARGIN_MS) return null;

    const theirs = new Set(keys);

    const missed = recent
      .since(since)
      ?.filter(
        (signal) => isFor(signal, name) && keysOfSignal(signal).some((key) => theirs.has(key)),
      );

    return missed && missed.length <= MAX_AT_ONCE ? missed : null;
  };

  return {
    /** Takes a notice of `core_live` as Postgres sent it. */
    hear: (payload: string) => {
      const signal = parseSignal(payload);

      count += 1;

      if (!signal) {
        log.warn({ payload }, 'live updates: unreadable signal');

        return;
      }

      recent.add(signal);
      rooms.hearing(signal).forEach((name) => queues.add(name, signal));
    },
    /** It listens, at first or again: every room begins again. */
    begin: () => {
      run = crypto.randomUUID();
      isListening = true;
      recent.setListening(true);
      rooms.names().forEach(queues.beginAgain);
    },
    /** It lost its connection, and hears nothing until it begins again: every browser polls. */
    lose: () => {
      if (!isListening) return;

      isListening = false;
      recent.setListening(false);
      rooms.names().forEach(queues.beginAgain);
    },
    /** It ends, and tells nobody anything. */
    end: () => {
      isListening = false;
      recent.setListening(false);
      queues.clear();
    },
    /** From this answer on the room is told what is heard under `keys` (`RoomWatcher`). */
    watch: (name: string, keys: string[], known: Known | null): Watched => {
      const missed = known && missedBy(name, keys, known);

      rooms.put(name, keys);

      return { ...now(), missed };
    },
    unwatch: rooms.remove,
    /** How many notices it heard, how many rooms listen and how many agents are open. */
    counts: () => {
      const names = rooms.names();
      const agents = names.filter((name) => objectOfRoom(name) !== null).length;

      return { heard: count, rooms: names.length - agents, agents };
    },
  };
};
