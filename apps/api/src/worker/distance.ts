import { env } from 'cloudflare:workers';
import { config } from '~/config';

/** Asks whether it encrypts (`SSLRequest`): Postgres and a pooler answer that before a sign-in. */
const QUESTION = Uint8Array.of(0, 0, 0, 8, 4, 210, 22, 47);

/** One trip can be slow by chance: the fastest of a few says how far it is. */
const TRIPS = 3;

const trip = async () => {
  const connection = (env.POOLER ?? env.POSTGRES).connect(new URL(config.data.url).host);

  try {
    await connection.opened;

    const asked = Date.now();

    await connection.writable.getWriter().write(QUESTION);
    await connection.readable.getReader().read();

    return Date.now() - asked;
  } finally {
    // The other side may have closed it first.
    await connection.close().catch(() => undefined);
  }
};

/** How many milliseconds a question to Postgres takes from here. */
export const distance = async () =>
  Math.min(...(await Promise.all(Array.from({ length: TRIPS }, trip))));
