import type { StreamMessage } from '@erxes/core-contract';
import type { Ended, LiveRoom, Told } from '~/live/room';
import { logger } from '~/logger';
import type { Admitted } from '~/modules/live/listen';
import { roomNamed } from './liveSockets';

/** How often a room hears that it is still served, well before it gives up (`src/live/worker.ts`). */
export const KEEP_MS = 60_000;

/** Messages of one moment go to a room in one call. */
const GATHER_MS = 5;

/** When a room that could not be reached is tried again, to have its browsers connect anew. */
const RETRY_MS = 1000;

const log = logger.child({ component: 'live' });

/** Gathers what a room's connections are told, and which end, into few calls. */
const gather = (live: LiveRoom, onError: (error: unknown) => void) => {
  let told: Told[] = [];
  let ended: Ended = { at: 0, ids: [] };
  let timer: NodeJS.Timeout | null = null;

  const flush = () => {
    if (timer) clearTimeout(timer);

    timer = null;

    const calls = told.length + ended.ids.length > 0 ? live.tell(told, ended) : null;

    told = [];
    ended = { at: 0, ids: [] };
    calls?.catch(onError);
  };

  const soon = () => {
    timer ??= setTimeout(flush, GATHER_MS);
  };

  return {
    say: (id: string, message: StreamMessage) => {
      const text = JSON.stringify(message);
      const last = told.at(-1);

      // A change goes to all who listen at once: they share one copy.
      if (last?.[0] === text) last[1].push(id);
      else told.push([text, [id]]);

      soon();
    },
    /** Has this browser connect anew, once it heard everything. */
    end: (id: string) => {
      // The time of the first: the others know no more than they were told.
      if (ended.ids.length === 0) ended.at = Date.now();

      ended.ids.push(id);
      soon();
    },
    flush,
  };
};

interface Guest {
  admitted: Admitted;
  /** When core let it in; null once its connection is there. */
  awaited: number | null;
}

interface RoomOptions {
  /** The run of core that serves it. */
  run: string;
  /** It could not be reached: its browsers may not have heard what they were told. */
  onLost: () => void;
}

/** Serves the connections in one room (`Live`). */
export const serveRoom = (name: string, { run, onLost }: RoomOptions) => {
  const live = roomNamed(name);
  const guests = new Map<string, Guest>();
  let retry: NodeJS.Timeout | null = null;

  const giveUp = (error: unknown) => {
    log.warn({ err: error, room: name }, 'live updates: a room could not be reached');
    onLost();
    guests.forEach(({ admitted }) => admitted.leave());
    guests.clear();
  };

  const forget = (id: string) => {
    guests.get(id)?.admitted.leave();
    guests.delete(id);
  };

  /** Says that the room is served, and forgets the connections that closed. Whether it heard. */
  const keep = async () => {
    const asked = [...guests];
    const ids = asked.map(([id]) => id);

    try {
      const here = new Set(await live.keep(run, ids));

      for (const [id, { awaited }] of asked)
        if (!here.has(id) && (awaited === null || Date.now() - awaited > KEEP_MS)) forget(id);

      return true;
    } catch (error) {
      giveUp(error);

      return false;
    }
  };

  const { say, end, flush } = gather(live, (error) => {
    giveUp(error);
    retry ??= setTimeout(() => {
      retry = null;
      void keep();
    }, RETRY_MS);
  });

  const endOne = (id: string) => {
    end(id);
    forget(id);
  };

  return {
    isEmpty: () => guests.size === 0,
    /** Counts it from now on; `begin` once its connection is in the room. */
    expect: (id: string, admitted: Admitted) => guests.set(id, { admitted, awaited: Date.now() }),
    begin: (id: string) => {
      const guest = guests.get(id);

      if (guest) {
        guest.awaited = null;
        guest.admitted.start({ say: (message) => say(id, message), end: () => endOne(id) });
        // Let in before a crash or a loss: nobody would ever tell it anything.
      } else end(id);
    },
    keep,
    close: () => {
      if (retry) clearTimeout(retry);

      [...guests.keys()].forEach(endOne);
      flush();
    },
  };
};
