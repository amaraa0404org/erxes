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

/** The longest the first object, which runs already, may take to say how far it is. */
const OWN_MS = 500;

/** The longest a spare may take, which starts for it. */
const SPARE_MS = 1400;

/** The longest the whole question may take: a call can wait for it. */
const LOOK_MS = 2000;

export const warn = async (fields: { core: string; err?: unknown }, message: string) => {
  // Settings nobody can read stop the logger too, and this module loads with the Worker.
  const loaded = await import('~/logger').catch(() => null);

  loaded?.logger.warn(fields, message);
};

/** How far an object is from Postgres; it starts where it stays, when it is asked for the first time. */
const distanceOf = async (name: string, longest: number) => {
  const ms = await Promise.race([
    objectNamed(name)
      .distance()
      .catch(() => Infinity),
    sleep(longest, Infinity),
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
 * that one is not near. Null when it is far and no spare says how far that one is.
 */
export const findNearest = async (home: string) => {
  const own = await distanceOf(home, OWN_MS);

  if (own.ms <= NEAR_MS) return home;

  const spares = Array.from({ length: SPARES }, (_, at) => `${home}${SEPARATOR}${at + 1}`);
  const spare = await nearestOf(spares.map((name) => distanceOf(name, SPARE_MS)));

  if (own.ms - spare.ms > NEARER_MS) return spare.name;

  return spare.ms === Infinity ? null : home;
};

/**
 * `findNearest`, asked from the city of `placement`: an object starts near the one who calls it
 * first, and cron or a visitor may call from anywhere. Null when nobody could say, as in the deploy
 * that brings this path: for about a minute after it, the code before may get the question.
 */
export const askNearest = async (home: string) => {
  const question = new Request(`http://core${NEAREST}?home=${encodeURIComponent(home)}`);

  const nearest = await Promise.race([
    env.NEAR_POSTGRES.fetch(question)
      .then((answer) => (answer.ok ? answer.text() : null))
      .catch(() => null),
    sleep(LOOK_MS, null),
  ]);

  if (nearest === null) await warn({ core: home }, 'could not look for a core nearer to Postgres');

  return nearest;
};
