import type { ExtensionModule, ServerPage } from '@erxes/core-contract';
import type { ExtensionWeb, Visitor } from '@erxes/extension';
import { extensions } from './extensions';

const webs = () => extensions().flatMap(({ name, web }) => (web ? [{ extension: name, web }] : []));

const moduleOf = (extension: string, web: ExtensionWeb, module: string): ExtensionModule => ({
  extension,
  manifestUrl: web.manifestUrl,
  remote: web.remote,
  module,
});

/** An extension bills workspaces: they have a Billing page. */
export const billingEnabled = () => webs().some(({ web }) => web.billing);

const modulesAt = (slot: 'store' | 'marketplace' | 'plugin' | 'billing' | 'credits') =>
  webs().flatMap(({ extension, web }) => {
    const module = web[slot];

    return module ? [moduleOf(extension, web, module)] : [];
  });

/** The extension that takes owners' messages about a workspace the server closed or deleted. */
export const contactHost = () =>
  extensions().find(({ workspaces, fetch }) => workspaces?.contact && fetch)?.name ?? null;

/** The Marketplace and Billing pages and the credits, each the first extension's that has one, and what others add to the Marketplace. */
export const extensionSlots = () => ({
  store: modulesAt('store')[0] ?? null,
  marketplace: modulesAt('marketplace'),
  plugin: modulesAt('plugin'),
  billing: modulesAt('billing')[0] ?? null,
  credits: modulesAt('credits')[0] ?? null,
  contactHost: contactHost(),
});

/** The pages about the whole server this person may open. */
export const serverPages = async (visitor: Visitor): Promise<ServerPage[]> => {
  const pages = webs().flatMap(({ extension, web }) =>
    (web.pages ?? []).map((page) => ({ extension, web, page })),
  );

  const shown = await Promise.all(pages.map(async ({ page }) => page.visible(visitor)));

  return pages
    .filter((_, index) => shown[index])
    .map(({ extension, web, page }) => ({
      ...moduleOf(extension, web, page.module),
      path: page.path,
      title: page.title,
    }));
};
