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

/** What was kept under `key` before it became a view goes on as one. */
const becomeView = (storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>, key: string) => {
  const before = workspaceStorageKey(key);
  const now = workspaceStorageKey(viewKey(key));
  const value = storage.getItem(before);

  if (value === null) return;

  try {
    if (storage.getItem(now) === null) storage.setItem(now, value);

    storage.removeItem(before);
  } catch {
    // Full storage: it stays where it is.
  }
};

/** A value this page holds that is no view: the name it is kept by, and what empties it. */
interface Own {
  key: () => string;
  empty: () => void;
}

/** They, by the storage they are kept in. */
const own = { local: new Set<Own>(), session: new Set<Own>() };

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
      getItem: (at) => {
        if (view) becomeView(browserStorage(session)(), key);

        return valid(json.getItem(workspaceStorageKey(at), initial));
      },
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
    own[session ? 'session' : 'local'].add({
      key: () => workspaceStorageKey(name),
      empty: () => getDefaultStore().set(kept, RESET),
    });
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

const WORKSPACE = 'erxes:o:';

const isIn = (key: string, orgIds: readonly string[]) =>
  orgIds.some((orgId) => key.startsWith(`${WORKSPACE}${orgId}:`));

/**
 * Drops what the browser keeps for one organisation. Its tabs, drafts and assistant state go
 * when the session no longer works there.
 */
export const forgetWorkspaceStorage = (orgId: string) => forgetKeys((key) => isIn(key, [orgId]));

/** Drops what is no view of the keys that match: all, by whatever name it was written. */
const forgetOwn = (from: readonly Kept[], matches: (key: string) => boolean = () => true) => {
  for (const kind of from) {
    own[kind].forEach(({ key, empty }) => matches(key()) && empty());
  }

  forgetKeys((key) => !VIEW.test(key) && matches(key), from);
};

/** Who works in an organisation. */
interface StorageMember {
  orgId: string;
  userId: string;
}

/**
 * Whose values a storage holds: `<orgId>:<userId>` for each organisation. A `*` is whoever signs
 * in there next, as when a workspace's old address handed them over from somebody signed out.
 */
const MEMBERS = 'erxes:account:members';

const entriesOf = (kept: string | null) => kept?.split(',').filter(Boolean) ?? [];

/** Whether `entry` is of `member`. One without an organisation is from before they were named. */
const isOf = (entry: string, { orgId, userId }: StorageMember) =>
  [`${orgId}:${userId}`, `${orgId}:*`, userId].includes(entry);

const holds = (entries: readonly string[], members: readonly StorageMember[]) =>
  members.some((member) => entries.some((entry) => isOf(entry, member)));

/** The entries of other organisations than these. */
const besides = (entries: readonly string[], orgIds: readonly string[]) =>
  entries.filter(
    (entry) => entry.includes(':') && !orgIds.some((orgId) => entry.startsWith(`${orgId}:`)),
  );

/**
 * Leaves only the views (`view`) in the browser, for a sign-out. It ended the sessions in
 * `orgIds`: while somebody works in another organisation on this browser, theirs stays, and what
 * is of none goes with an `account`. The page still shows until the next one loads, and keeps
 * nothing any more.
 */
export const forgetPerson = ({
  orgIds,
  account,
}: {
  orgIds: readonly string[];
  account: boolean;
}) => {
  const leaves = (key: string) =>
    isIn(key, orgIds) || (account && !key.startsWith(WORKSPACE) && key !== MEMBERS);

  for (const kind of KEPT) {
    try {
      const storage = window[`${kind}Storage`];
      const others = besides(entriesOf(storage.getItem(MEMBERS)), orgIds);

      forgetOwn([kind], others.length ? leaves : undefined);

      if (others.length) storage.setItem(MEMBERS, others.join(','));
    } catch {
      // Blocked storage keeps nothing of anybody's.
    }
  }

  ended = true;
};

/**
 * Leaves what the browser keeps only to whose it is. `members` are the signed-in person's, one
 * per organisation: in one where somebody else was last, all that is no view goes, and when none
 * of them was here, everywhere. An organisation they aren't signed in to now keeps its own.
 */
export const keepOnlyFor = (members: readonly StorageMember[]) => {
  ended = false;

  for (const kind of KEPT) {
    try {
      const storage = window[`${kind}Storage`];
      const kept = entriesOf(storage.getItem(MEMBERS));
      const entries = holds(kept, members) ? kept : [];
      const others = members.filter((member) => !holds(entries, [member]));

      const theirs = (key: string) =>
        isIn(
          key,
          others.map(({ orgId }) => orgId),
        );

      forgetOwn([kind], entries.length ? theirs : undefined);

      storage.setItem(
        MEMBERS,
        [
          ...besides(
            entries,
            members.map(({ orgId }) => orgId),
          ),
          ...members.map(({ orgId, userId }) => `${orgId}:${userId}`),
        ].join(','),
      );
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
export const endWithPerson = (members: readonly StorageMember[], onEnd: () => void) => {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== MEMBERS || holds(entriesOf(event.newValue), members)) return;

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
