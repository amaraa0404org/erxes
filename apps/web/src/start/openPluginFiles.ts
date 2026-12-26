/** Where the browser keeps, for each of a workspace's plugin pages, the files that page loaded. */
export const PLUGIN_FILES = 'plugins:files';

/** One plugin page's files, by their paths in the folder its build is served from. */
export interface PluginFiles {
  folder: string;
  files: string[];
}

/**
 * Asks for the open plugin's files while erxes itself still loads: the address names the plugin,
 * and its last visit left the list. Files outside the plugin's own folder are never asked for, and
 * one that is gone drops the list. It runs in the page's head, before every other script, as its
 * own source text (rsbuild.config.ts): it reads nothing from outside itself.
 */
export const askForOpenPluginFiles = (name: string) => {
  try {
    const [, orgId, page = ''] = /^(?:\/o\/([^/]+))?(\/.*)?$/.exec(location.pathname) ?? [];
    const key = orgId ? `erxes:o:${orgId}:${name}` : `erxes:${name}`;
    const kept: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    const pages: [string, unknown][] = Object.entries(kept ?? {});

    const open = pages.find(([base]) => page === base || page.startsWith(`${base}/`))?.[1];

    if (typeof open !== 'object' || !open || !('folder' in open) || !('files' in open)) return;

    const { folder, files } = open;

    if (typeof folder !== 'string' || !Array.isArray(files)) return;

    for (const file of files) {
      const { href } = new URL(String(file), folder);

      if (!href.startsWith(folder)) continue;

      const link = document.createElement('link');

      link.addEventListener('error', () => localStorage.removeItem(key));
      document.head.append(Object.assign(link, { rel: 'preload', as: 'script', href }));
    }
  } catch {
    // Blocked storage, or something else in it: the plugin loads when erxes asks for it.
  }
};
