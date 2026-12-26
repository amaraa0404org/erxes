import { logger } from '~/logger';
import type { Admitted } from '~/modules/live/listen';
import { roomNamed } from './liveSockets';

/** How often a room hears that it is still served, well before it gives up (`src/live/worker.ts`). */
export const KEEP_MS = 30_000;

/** Messages of one moment go to a room in one call. */
const GATHER_MS = 5;

const log = logger.child({ component: 'live' });

interface Guest {
  admitted: Admitted;
  /** When core let it in; null once its connection is there. */
  awaited: number | null;
}

/** Serves the connections in one room (`Live`). `lost`: it can't be reached, so it is left alone. */
export const serveRoom = (name: string, lost: () => void) => {
  const live = roomNamed(name);
  const guests = new Map<string, Guest>();
  const told: [id: string, message: string][] = [];
  let timer: NodeJS.Timeout | null = null;

  const giveUp = (error: unknown) => {
    log.warn({ err: error, room: name }, 'live updates: a room could not be reached');
    guests.forEach(({ admitted }) => admitted.leave());
    guests.clear();
    lost();
  };

  const flush = () => {
    if (timer) clearTimeout(timer);

    timer = null;

    if (told.length > 0) live.tell(told.splice(0)).catch(giveUp);
  };

  const forget = (id: string) => {
    guests.get(id)?.admitted.leave();
    guests.delete(id);
  };

  /** Has these browsers connect anew, once they heard everything. */
  const end = (ids: string[]) => {
    flush();
    live.end(ids).catch(giveUp);
    ids.forEach(forget);
  };

  return {
    isEmpty: () => guests.size === 0,
    /** Counts it from now on; `begin` once its connection is in the room. */
    expect: (id: string, admitted: Admitted) => guests.set(id, { admitted, awaited: Date.now() }),
    begin: (id: string) => {
      const guest = guests.get(id);

      if (!guest) return;

      guest.awaited = null;
      guest.admitted.start({
        say: (message) => {
          told.push([id, JSON.stringify(message)]);
          timer ??= setTimeout(flush, GATHER_MS);
        },
        end: () => end([id]),
      });
    },
    /** Says that the room is served, and forgets the connections that closed. */
    keep: async () => {
      const asked = [...guests];

      try {
        const here = new Set(await live.keep(asked.map(([id]) => id)));

        for (const [id, { awaited }] of asked)
          if (!here.has(id) && (awaited === null || Date.now() - awaited > KEEP_MS)) forget(id);
      } catch (error) {
        giveUp(error);
      }
    },
    close: () => end([...guests.keys()]),
  };
};
