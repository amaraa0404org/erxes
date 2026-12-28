import type { DurableObjectState } from 'cloudflare:workers';
import type { LiveSignal } from '~/modules/live/signals';
import { isFor } from '../agents/agentRooms';
import { keysOfSignal } from '../live/rooms';

type Storage = DurableObjectState['storage']['kv'];

const PREFIX = 'room:';

interface Room {
  keys: string[];
  /** Rises each time the room says that it is here. */
  turn: number;
}

/**
 * The rooms somebody listens in, and what each hears of. It is kept in the doorbell's storage, so a
 * new doorbell knows them at once; a room that says nothing new writes nothing, and no signal does.
 */
export const roomIndex = (storage: Storage) => {
  const rooms = new Map<string, Room>();
  /** The rooms that hear of a key. */
  const hearing = new Map<string, Set<string>>();
  let turns = 0;

  const add = (name: string, keys: string[]) => {
    turns += 1;
    rooms.set(name, { keys, turn: turns });

    for (const key of keys) {
      const names = hearing.get(key);

      if (names) names.add(name);
      else hearing.set(key, new Set([name]));
    }
  };

  const drop = (name: string) => {
    for (const key of rooms.get(name)?.keys ?? []) {
      const names = hearing.get(key);

      names?.delete(name);

      if (names?.size === 0) hearing.delete(key);
    }

    return rooms.delete(name);
  };

  for (const [key, keys] of storage.list<string[]>({ prefix: PREFIX }))
    add(key.slice(PREFIX.length), keys);

  return {
    names: () => [...rooms.keys()],
    /** Which time it is that the room says it is here; undefined for one that isn't. */
    turnOf: (name: string) => rooms.get(name)?.turn,
    put: (name: string, keys: string[]) => {
      const known = rooms.get(name)?.keys;

      const isSame =
        known?.length === keys.length && known.every((key, index) => key === keys[index]);

      drop(name);
      add(name, keys);

      if (!isSame) storage.put(`${PREFIX}${name}`, keys);
    },
    remove: (name: string) => {
      if (drop(name)) storage.delete(`${PREFIX}${name}`);
    },
    /** The rooms that hear of a signal. */
    hearing: (signal: LiveSignal) =>
      new Set(
        keysOfSignal(signal)
          .flatMap((key) => [...(hearing.get(key) ?? [])])
          .filter((name) => isFor(signal, name)),
      ),
  };
};
