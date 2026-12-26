/** Where the browser keeps, for each of a workspace's plugin pages, the files that page loaded. */
export const PLUGIN_FILES = 'plugins:files';

/**
 * Asks for the open plugin's files while erxes itself still loads: the address names the plugin,
 * and its last visit left the list. It runs in the page's head, before every other script, as its
 * own source text (rsbuild.config.ts): it reads nothing from outside itself.
 */
export const askForOpenPluginFiles = (name: string) => {
  try {
    const [, orgId, page = ''] = /^(?:\/o\/([^/]+))?(\/.*)?$/.exec(location.pathname) ?? [];
    const kept = localStorage.getItem(orgId ? `erxes:o:${orgId}:${name}` : `erxes:${name}`);
    const files: unknown = JSON.parse(kept ?? '{}');
    const all: [string, unknown][] = Object.entries(files ?? {});

    for (const [base, hrefs] of all) {
      if (!Array.isArray(hrefs) || (page !== base && !page.startsWith(`${base}/`))) continue;

      for (const href of hrefs.map(String))
        document.head.append(
          Object.assign(document.createElement('link'), { rel: 'preload', as: 'script', href }),
        );
    }
  } catch {
    // Blocked storage, or something else in it: the plugin loads when erxes asks for it.
  }
};
