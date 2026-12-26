import { env, waitUntil } from 'cloudflare:workers';
import { isSettled, type Place } from './cores';
import { askNearest, warn } from './nearest';

/** Where a home keeps the name of the core it stands for. */
const PLACE = 'place';

/** How long a home asks for its place right after a deploy, while the code before may answer. */
const PATIENCE_MS = 30_000;

/** How long a note stays: 90 days. Few deploys run longer, and their homes know it still. */
const NOTE_S = 90 * 24 * 60 * 60;

/** Notes a home's place where a caller reads it while the home sleeps (`PLACES`). */
const notePlace = (home: string, place: string) =>
  env.PLACES.put(home, place, { expirationTtl: NOTE_S }).catch((err: unknown) =>
    warn({ core: home, err }, 'could not note where a core is'),
  );

interface Storage {
  get: <T>(key: string) => Promise<T | undefined>;
  put: (key: string, value: unknown) => Promise<void>;
}

/** The place this home of a deploy noted, or finds and notes now (`askNearest`). */
export const findPlace = async (
  storage: Storage,
  deploy: string | null,
  home: string,
): Promise<Place> => {
  const kept = await storage.get<string>(PLACE);

  if (kept) return { name: kept, isNoted: true };

  const isFresh = deploy !== null && !isSettled(deploy);
  const name = await askNearest(home, isFresh ? PATIENCE_MS : 0);

  // The next time it starts, it asks again.
  if (name === null) return { name: home, isNoted: false };

  await storage.put(PLACE, name);
  waitUntil(notePlace(home, name));

  return { name, isNoted: true };
};
