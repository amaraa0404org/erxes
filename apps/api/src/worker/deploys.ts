/** How long the running deploy may be silent before cron's word gives its place to an older one. */
const HEARD_MS = 90_000;

/** How long it may be silent before nobody knows whether core works. */
const SILENT_MS = 3 * 60_000;

/** How long after a deploy its own word counts, without cron's. */
export const SETTLE_MS = 5 * 60_000;

export interface Running {
  deploy: string;
  /** The one it took over from. */
  before: string | null;
  /** The newest that ever ran. */
  newest: string;
  /** When cron last named it while its jobs ran. */
  heard: number;
  /** Its cores that stay awake, as its background core last said. */
  held: string[];
}

interface Store {
  get: (key: string) => Promise<Running | undefined>;
  put: (key: string, value: Running) => Promise<void>;
}

/** What the background core of a deploy says of itself. */
export interface Word {
  deploy: string;
  /** Whether cron called it: cron calls only the deploy that is live. */
  byCron: boolean;
  /** Whether its jobs run. */
  works: boolean;
  /** Its cores that stay awake (`Relay.held`). */
  held: string[];
}

/** `runs`; `next`: it does once its jobs run; `replaced`: another one does. */
export type Turn = 'runs' | 'next' | 'replaced';

const KEY = 'running';

/**
 * Which deploy runs, the one before it, the newest that ever ran, whether cron's one works, and
 * which of its cores stay awake.
 */
export const readDeploys = async (store: Store) => {
  const running = await store.get(KEY);
  const isHeard = running !== undefined && Date.now() - running.heard < SILENT_MS;

  return {
    running: running?.deploy ?? null,
    before: running?.before ?? null,
    newest: running?.newest ?? null,
    isHeard,
    held: isHeard ? running.held : [],
  };
};

const isNewer = (deploy: string, than: string) => Date.parse(deploy) > Date.parse(than);

/**
 * One newer than all that ever ran takes over at once. One that ran before, or was passed over,
 * comes back only when cron names it and no other: after a rollback the newer one still speaks up.
 */
const mayRun = ({ deploy, byCron }: Word, running: Running) => {
  if (isNewer(deploy, running.newest)) return byCron || Date.now() - Date.parse(deploy) < SETTLE_MS;

  return byCron && Date.now() - running.heard > HEARD_MS;
};

/** A deploy's background core says so here every half minute, and hears whether its deploy runs. */
export const announce = async (store: Store, word: Word): Promise<Turn> => {
  const { deploy, byCron, works, held } = word;
  const running = await store.get(KEY);

  if (running?.deploy === deploy) {
    const heard = byCron && works ? Date.now() : running.heard;

    await store.put(KEY, { ...running, heard, held });

    return 'runs';
  }

  if (running && !mayRun(word, running)) return 'replaced';

  if (!works) return 'next';

  await store.put(KEY, {
    deploy,
    before: running?.deploy ?? null,
    newest: running && isNewer(running.newest, deploy) ? running.newest : deploy,
    heard: Date.now(),
    held,
  });

  return 'runs';
};
