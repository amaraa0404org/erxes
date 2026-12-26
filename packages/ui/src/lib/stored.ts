import { atomFamily } from 'jotai-family';
import { getDefaultStore } from 'jotai';
import { atomWithStorage, createJSONStorage, RESET } from 'jotai/utils';
import type { z } from 'zod';
import { workspaceStorageKey } from 'erxes-ui/utils/workspace';

/*
 * Everything the browser keeps goes through here: one atom per key, named
 * `erxes:<area>:<name>` (a plugin's `<plugin>:<name>`), read through a zod schema. On a page
 * under `/o/<orgId>/` the key is the organisation's own (`workspaceStorageKey`), except
 * `erxes:ui:` and `erxes:account:` ones. What is there belongs to who is signed in and goes when
 * they sign out, whoever wrote it and by whatever name; only a `view` stays, and `erxes:ui:`.
 * A value that is missing, malformed or from an older shape reads as `initial`, from storage and
 * from other tabs alike. Blocked storage (a sandboxed frame) or full storage keeps the value for
 * this page only.
 */

interface StoredOptions<T> {
  key: string;
  schema: z.ZodType<T>;
  initial: NoInfer<T>;
  /** sessionStorage: kept for this tab until it closes. */
  session?: boolean;
  /**
   * How somebody likes their screen (a width, a table's columns, folded groups), and nothing
   * about their work: it stays in the browser when they sign out.
   */
  view?: boolean;
}

/** Reading the storage itself throws where it is blocked; then nothing is kept. */
const nothingKept = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

const browserStorage = (session?: boolean) => () => {
  try {
    return session ? window.sessionStorage : window.localStorage;
  } catch {
    return nothingKept;
  }
};

/** A view says so in its key, so signing out knows it in every organisation, loaded or not. */
const VIEW = /^erxes:(?:ui:|(?:o:[^:]+:)?view:)/;

const viewKey = (key: string) => `erxes:view:${key.replace(/^erxes:/, '')}`;

/** Empties the values this page holds that are no view, by the storage they are kept in. */
const emptyOwn = { local: new Set<() => void>(), session: new Set<() => void>() };

/** Set once who used this page signed out: the page still shows, and keeps nothing any more. */
let ended = false;

/** An atom kept in browser storage under `key`. */
export const stored = <T>({ key, schema, initial, session, view }: StoredOptions<T>) => {
  const json = createJSONStorage<T>(browserStorage(session));
  const subscribe = json.subscribe;
  const name = view ? viewKey(key) : key;
  const stays = VIEW.test(name);

  const valid = (value: unknown) => {
    const parsed = schema.safeParse(value);

    return parsed.success ? parsed.data : initial;
  };

  // The key is placed when it's read, after web has set the page's organisation.
  const kept = atomWithStorage(
    name,
    initial,
    {
      getItem: (at) => valid(json.getItem(workspaceStorageKey(at), initial)),
      setItem: (at, value) => {
        if (ended && !stays) return;

        try {
          json.setItem(workspaceStorageKey(at), value);
        } catch {
          // Full storage: the value lasts for this page.
        }
      },
      removeItem: (at) => json.removeItem(workspaceStorageKey(at)),
      subscribe:
        subscribe &&
        ((at, callback) =>
          subscribe(workspaceStorageKey(at), (value) => callback(valid(value)), initial)),
    },
    { getOnInit: true },
  );

  if (!stays) {
    emptyOwn[session ? 'session' : 'local'].add(() => getDefaultStore().set(kept, RESET));
  }

  return kept;
};

/** What the browser keeps for good, and for this tab. */
const KEPT = ['local', 'session'] as const;

type Kept = (typeof KEPT)[number];

/** Drops the keys that match from what the browser keeps. */
const forgetKeys = (matches: (key: string) => boolean, from: readonly Kept[] = KEPT) => {
  for (const kind of from) {
    try {
      const storage = window[`${kind}Storage`];
      const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index));

      keys
        .filter((key): key is string => key !== null && matches(key))
        .forEach((key) => storage.removeItem(key));
    } catch {
      // Blocked storage keeps nothing to drop.
    }
  }
};

/**
 * Drops what the browser keeps for one organisation. Its tabs, drafts and assistant state go
 * when the session no longer works there.
 */
export const forgetWorkspaceStorage = (orgId: string) =>
  forgetKeys((key) => key.startsWith(`erxes:o:${orgId}:`));

/** Drops all that is no view, in every organisation and by whatever name it was written. */
const forgetOwn = (from: readonly Kept[]) => {
  for (const kind of from) emptyOwn[kind].forEach((empty) => empty());

  forgetKeys((key) => !VIEW.test(key), from);
};

/**
 * Leaves only the views (`view`) in the browser, for a sign-out. The page still shows until the
 * next one loads, and keeps nothing any more.
 */
export const forgetPerson = () => {
  forgetOwn(KEPT);
  ended = true;
};

/** Whose values a storage holds: the ids of their members, one per organisation. */
const MEMBERS = 'erxes:account:members';

const includesAny = (kept: string | null, members: readonly string[]) =>
  (kept?.split(',') ?? []).some((member) => members.includes(member));

/**
 * Leaves what the browser keeps only to whose it is. `members` are the signed-in person's, one
 * per organisation; when none of them was here last, all that is no view goes.
 */
export const keepOnlyFor = (members: readonly string[]) => {
  ended = false;

  for (const kind of KEPT) {
    try {
      const storage = window[`${kind}Storage`];

      if (!includesAny(storage.getItem(MEMBERS), members)) forgetOwn([kind]);

      storage.setItem(MEMBERS, members.join(','));
    } catch {
      // Blocked storage keeps nothing of anybody's.
    }
  }
};

/**
 * Forgets here too once another tab signs these `members` out. Or somebody else in: that tab
 * can't reach what this one keeps for itself. `onEnd` then takes the page away. Returns what
 * stops it.
 */
export const endWithPerson = (members: readonly string[], onEnd: () => void) => {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== MEMBERS || includesAny(event.newValue, members)) return;

    forgetOwn(['session']);
    ended = true;
    onEnd();
  };

  window.addEventListener('storage', onStorage);

  return () => window.removeEventListener('storage', onStorage);
};

/** One stored atom per id (a table, a user, a list), under `<key>:<id>`. */
export const storedFamily = <T>({ key, ...options }: StoredOptions<T>) =>
  atomFamily((id: string) => stored({ key: `${key}:${id}`, ...options }));
