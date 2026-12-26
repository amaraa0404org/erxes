import { setTimeout as sleep } from 'node:timers/promises';
import { env } from 'cloudflare:workers';
import { objectNamed, SEPARATOR } from './cores';

/** Where core's Worker answers `askNearest`. Web passes no such path on. */
export const NEAREST = '/nearest';

/**
 * How many objects are tried besides the first. Cloudflare starts about half of them in the city
 * of `placement` and the others in one near it.
 */
const SPARES = 8;

/** As near to Postgres as an object needs to be, in milliseconds: a trip inside its city takes 5. */
const NEAR_MS = 10;

/** How many milliseconds nearer another one must be to take the first one's place. */
const NEARER_MS = 5;

/** The longest one object may take to say how far it is. */
const ANSWER_MS = 3000;

/** How long to wait before asking again (`ask`). */
const AGAIN_MS = 1000;

export const warn = async (fields: { core: string; err?: unknown }, message: string) => {
  // Settings nobody can read stop the logger too, and this module loads with the Worker.
  const loaded = await import('~/logger').catch(() => null);

  loaded?.logger.warn(fields, message);
};

/** How far an object is from Postgres; it starts where it stays, when it is asked for the first time. */
const distanceOf = async (name: string) => {
  const ms = await Promise.race([
    objectNamed(name)
      .distance()
      .catch(() => Infinity),
    sleep(ANSWER_MS, Infinity),
  ]);

  return { name, ms };
};

type Found = Awaited<ReturnType<typeof distanceOf>>;

/** The first of them that says it is near, else the nearest once all have answered. */
const nearestOf = async (asked: Promise<Found>[]) => {
  const near = asked.map(async (one) => {
    const found = await one;

    if (found.ms > NEAR_MS) throw new Error('not near');

    return found;
  });

  return Promise.any(near).catch(async () =>
    (await Promise.all(asked)).reduce((best, other) => (other.ms < best.ms ? other : best)),
  );
};

/**
 * An object near Postgres: the one with this name, else one of its spares, which start only when
 * that one is not near. Null when none of them reaches Postgres.
 */
export const findNearest = async (home: string) => {
  const own = await distanceOf(home);

  if (own.ms <= NEAR_MS) return home;

  const spares = Array.from({ length: SPARES }, (_, at) => `${home}${SEPARATOR}${at + 1}`);
  const spare = await nearestOf(spares.map(distanceOf));

  if (own.ms - spare.ms > NEARER_MS) return spare.name;

  return own.ms === Infinity ? null : home;
};

/**
 * Asks core's Worker for the nearest. For about a minute after a deploy the code before may get the
 * question, which can't answer it: then it asks again, at the latest `until`.
 */
const ask = async (home: string, until: number): Promise<string | null> => {
  const answer = await env.NEAR_POSTGRES.fetch(
    new Request(`http://core${NEAREST}?home=${encodeURIComponent(home)}`),
  ).catch(() => null);

  if (answer?.ok) return answer.text();

  if (answer?.status === 503 || Date.now() >= until) return null;

  await sleep(AGAIN_MS);

  return ask(home, until);
};

/**
 * `findNearest`, asked from the city of `placement`: an object starts near the one who calls it
 * first, and cron or a visitor may call from anywhere. It asks for `patienceMs` at most; null when
 * nobody could say.
 */
export const askNearest = async (home: string, patienceMs: number) => {
  const nearest = await ask(home, Date.now() + patienceMs);

  if (nearest !== null) return nearest;

  await warn({ core: home }, 'could not look for a core nearer to Postgres');

  return null;
};
