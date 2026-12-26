import { getDefaultStore } from 'jotai';
import { forgetStored, stored } from 'erxes-ui';
import { useEffect } from 'react';
import { z } from 'zod';
import { ranScripts } from '~/lib/federation';
import { PLUGIN_FILES, type PluginFiles } from '~/start/openPluginFiles';

/** How long after a plugin's page shows its files are noted: by then its lists have come too. */
const NOTED_AFTER = 3000;

/** More would hold up erxes's own scripts; a page loads about 15. */
const MOST = 40;

const KEY = `erxes:${PLUGIN_FILES}`;

const keptFiles = stored<Record<string, PluginFiles>>({
  key: KEY,
  schema: z.record(z.string(), z.object({ folder: z.url(), files: z.array(z.string()) })),
  initial: {},
});

/**
 * Notes which files the plugin's page at `base` loaded from its build, `entry`'s folder, for
 * `askForOpenPluginFiles` when somebody opens it again.
 */
export const useKeepPluginFiles = (base: string, entry: string | undefined, shown: boolean) => {
  useEffect(() => {
    if (!shown || !entry) return undefined;

    const noted = setTimeout(() => {
      const folder = new URL('.', new URL(entry, location.href)).href;

      const files = [...ranScripts]
        .filter((src) => src.startsWith(folder))
        .slice(0, MOST)
        .map((src) => src.slice(folder.length));

      if (files.length)
        getDefaultStore().set(keptFiles, (kept) => ({ ...kept, [base]: { folder, files } }));
    }, NOTED_AFTER);

    return () => clearTimeout(noted);
  }, [base, entry, shown]);
};

/** Drops the files of the plugin that was at `path` and isn't there any more. */
export const useDropPluginFiles = (path: string) => {
  useEffect(() => {
    getDefaultStore().set(keptFiles, (kept) =>
      Object.fromEntries(
        Object.entries(kept).filter(([base]) => path !== base && !path.startsWith(`${base}/`)),
      ),
    );
  }, [path]);
};

/** Drops every workspace's list, for who signs in here next. */
export const forgetPluginFiles = () => forgetStored(KEY);
