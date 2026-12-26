import { getDefaultStore } from 'jotai';
import { stored } from 'erxes-ui';
import { useEffect } from 'react';
import { z } from 'zod';
import { PLUGIN_FILES } from '~/start/openPluginFiles';

/** How long after a plugin's page shows its files are noted: by then its lists have come too. */
const NOTED_AFTER = 3000;

/** More would hold up erxes's own scripts; a page loads about 15. */
const MOST = 40;

const keptFiles = stored<Record<string, string[]>>({
  key: `erxes:${PLUGIN_FILES}`,
  schema: z.record(z.string(), z.array(z.string())),
  initial: {},
});

/** The scripts that ran in this tab: files asked for ahead that a new version dropped never do. */
const ran = new Set<string>();

// A script's `load` doesn't bubble; on its way down the document hears it.
document.addEventListener(
  'load',
  ({ target }) => {
    if (target instanceof HTMLScriptElement && target.src) ran.add(target.src);
  },
  true,
);

/**
 * Notes which files the plugin's page at `base` loaded from its build, `entry`'s folder, for
 * `askForOpenPluginFiles` when somebody opens it again.
 */
export const useKeepPluginFiles = (base: string, entry: string | undefined, shown: boolean) => {
  useEffect(() => {
    if (!shown || !entry) return undefined;

    const noted = setTimeout(() => {
      const folder = new URL('.', new URL(entry, location.href)).href;
      const files = [...ran].filter((src) => src.startsWith(folder)).slice(0, MOST);

      if (files.length) getDefaultStore().set(keptFiles, (kept) => ({ ...kept, [base]: files }));
    }, NOTED_AFTER);

    return () => clearTimeout(noted);
  }, [base, entry, shown]);
};
