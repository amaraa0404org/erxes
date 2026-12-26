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

/** How many milliseconds nearer to Postgres another one must be to take the first one's place. */
const NEARER_MS = 5;

/** The longest one object may take to say how far it is. */
const ANSWER_MS = 3000;

/** How far an object is from Postgres; it starts where it stays, when it is asked for the first time. */
const distanceOf = (name: string) =>
  Promise.race([
    objectNamed(name)
      .distance()
      .catch(() => Infinity),
    sleep(ANSWER_MS, Infinity),
  ]);

/** The object nearest to Postgres: the one with this name, or one of its spares. */
export const findNearest = async (home: string) => {
  const spares = Array.from({ length: SPARES }, (_, at) => `${home}${SEPARATOR}${at + 1}`);

  const [own, ...others] = await Promise.all(
    [home, ...spares].map(async (name) => ({ name, ms: await distanceOf(name) })),
  );

  return others.reduce(
    (best, other) => (best.ms - other.ms > (best === own ? NEARER_MS : 0) ? other : best),
    own ?? { name: home, ms: Infinity },
  ).name;
};

/**
 * `findNearest`, asked from the city of `placement`: an object starts near the one who calls it
 * first, and cron or a visitor may call from anywhere. Without an answer the first one stays.
 */
export const askNearest = async (home: string) => {
  try {
    const answer = await env.NEAR_POSTGRES.fetch(
      new Request(`http://core${NEAREST}?home=${encodeURIComponent(home)}`),
    );

    if (!answer.ok) throw new Error(`answered ${answer.status}`);

    return await answer.text();
  } catch (error) {
    // Settings nobody can read stop the logger too, and this module loads with the Worker.
    const loaded = await import('~/logger').catch(() => null);

    loaded?.logger.warn({ err: error, core: home }, 'could not look for a core nearer to Postgres');

    return home;
  }
};
