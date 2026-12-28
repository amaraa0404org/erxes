import { Client, type ClientConfig } from 'pg';

/** How often it asks Postgres whether it still listens: a connection can be lost without a word. */
const CHECK_MS = 10_000;

/** How long Postgres may take to let it in, and to answer. */
const CONNECT_MS = 10_000;
const ANSWER_MS = 5000;

/** Tried again after 1 s, 2 s, 4 s … up to 30 s, with jitter so servers don't come back in step. */
const RETRY_MS = 1000;
const MAX_RETRY_MS = 30_000;

export interface Hears {
  /** What a committed change announces (`core_live_topic`), as Postgres sent it. */
  signal: (payload: string) => void;
  /** It listens, at first or again: what was said before was missed. */
  listening: () => void;
  /** It hears nothing until `listening`. Said again each time it can't come back. */
  lost: (error: unknown) => void;
}

/**
 * Hears core's live updates on a connection of its own, which opens again when it is lost. For
 * Node's server (`./hub.ts`) and the doorbell, so it imports none of core's settings or logger.
 */
export const openEar = (connection: ClientConfig, { signal, listening, lost }: Hears) => {
  /** The connection that listens or is about to. */
  let client: Client | null = null;
  /** Its next check, or the next try. */
  let timer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;

  const soon = (ms: number, next: () => Promise<void>) => {
    timer = setTimeout(() => void next(), ms);
    timer.unref();
  };

  const drop = (dropped: Client, error: unknown) => {
    // Lost already, or closed here.
    if (client !== dropped) return;

    client = null;

    if (timer) clearTimeout(timer);

    dropped.end().catch(() => undefined);
    soon(Math.min(MAX_RETRY_MS, RETRY_MS * 2 ** attempt) * (0.75 + Math.random() / 2), connect);
    attempt += 1;
    lost(error);
  };

  const check = async (checked: Client) => {
    try {
      const { rows } = await checked.query<{ listens: boolean }>(
        `select 'core_live' in (select pg_listening_channels()) as listens`,
      );

      if (!rows[0]?.listens) throw new Error('Postgres no longer has it as a listener');

      if (client === checked) soon(CHECK_MS, () => check(checked));
    } catch (error) {
      drop(checked, error);
    }
  };

  const connect = async () => {
    const next = new Client({
      ...connection,
      keepAlive: true,
      connectionTimeoutMillis: CONNECT_MS,
      query_timeout: ANSWER_MS,
    });

    client = next;
    next.on('notification', ({ payload }) => {
      if (client === next) signal(payload ?? '');
    });
    next.on('error', (error) => drop(next, error));
    next.on('end', () => drop(next, new Error('the connection ended')));

    try {
      await next.connect();
      await next.query('LISTEN core_live');
    } catch (error) {
      drop(next, error);
    }

    if (client !== next) return;

    attempt = 0;
    soon(CHECK_MS, () => check(next));
    listening();
  };

  void connect();

  return {
    close: async () => {
      const open = client;

      client = null;

      if (timer) clearTimeout(timer);

      await open?.end().catch(() => undefined);
    },
  };
};
