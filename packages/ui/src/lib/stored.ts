import { atomFamily } from 'jotai-family';
import { atomWithStorage, createJSONStorage } from 'jotai/utils';
import type { z } from 'zod';
import { workspaceStorageKey } from 'erxes-ui/utils/workspace';

/*
 * Everything the browser keeps goes through here: one atom per key, named
 * `erxes:<area>:<name>`, read through a zod schema. On a page under `/o/<orgId>/` the key is
 * the organisation's own (`workspaceStorageKey`), except `erxes:ui:` and `erxes:account:` ones.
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

/** An atom kept in browser storage under `key`. */
export const stored = <T>({ key, schema, initial, session }: StoredOptions<T>) => {
  const json = createJSONStorage<T>(browserStorage(session));
  const subscribe = json.subscribe;

  const valid = (value: unknown) => {
    const parsed = schema.safeParse(value);

    return parsed.success ? parsed.data : initial;
  };

  // The key is placed when it's read, after web has set the page's organisation.
  return atomWithStorage(
    key,
    initial,
    {
      getItem: (name) => valid(json.getItem(workspaceStorageKey(name), initial)),
      setItem: (name, value) => {
        try {
          json.setItem(workspaceStorageKey(name), value);
        } catch {
          // Full storage: the value lasts for this page.
        }
      },
      removeItem: (name) => json.removeItem(workspaceStorageKey(name)),
      subscribe:
        subscribe &&
        ((name, callback) =>
          subscribe(workspaceStorageKey(name), (value) => callback(valid(value)), initial)),
    },
    { getOnInit: true },
  );
};

/** Drops the keys that match from what the browser keeps, for good and for this tab. */
const forgetKeys = (matches: (key: string) => boolean) => {
  for (const session of [false, true]) {
    try {
      const storage = session ? window.sessionStorage : window.localStorage;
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

/** Drops one value (`erxes:<area>:<name>`) in every organisation. */
export const forgetStored = (key: string) => {
  const name = key.slice('erxes:'.length);

  forgetKeys((kept) => kept === key || /^erxes:o:[^:]+:(.*)$/.exec(kept)?.[1] === name);
};

/** One stored atom per id (a table, a user, a list), under `<key>:<id>`. */
export const storedFamily = <T>({ key, ...options }: StoredOptions<T>) =>
  atomFamily((id: string) => stored({ key: `${key}:${id}`, ...options }));
