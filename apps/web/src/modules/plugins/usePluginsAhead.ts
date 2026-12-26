import { useQueryClient } from '@tanstack/react-query';
import { loadPluginSession } from 'erxes-ui';
import { useEffect, useEffectEvent } from 'react';
import { routerBasename } from '~/modules/workspaces/workspaces';
import { opens, pluginApps } from './pluginConfig';
import { pluginPageQuery } from './pluginPage';
import { usePlugins } from './usePlugins';

/** How long the pointer or the focus stays before a page loads: passing over a menu loads nothing. */
const STAYS_MS = 60;

/**
 * The page of this workspace that `target` leads to: a link's, or the one `data-leads-to` names
 * on a button, tab or search result that opens one.
 */
const pageAt = (target: EventTarget | null) => {
  const lead = target instanceof Element ? target.closest('[data-leads-to], a[href]') : null;
  const named = lead?.getAttribute('data-leads-to');

  if (named) return named.replace(/[?#].*/, '');

  if (!(lead instanceof HTMLAnchorElement) || lead.origin !== window.location.origin) return null;

  const base = routerBasename ?? '';

  return lead.pathname.startsWith(`${base}/`) ? lead.pathname.slice(base.length) : null;
};

/**
 * Loads a plugin's code and this member's session for it as the pointer or the focus comes to
 * something that leads to its pages, before the click. Never its data.
 */
export const usePluginsAhead = () => {
  const client = useQueryClient();
  const { plugins, remotes } = usePlugins();

  const load = useEffectEvent((page: string) => {
    for (const { remote, plugin, frame, config } of plugins) {
      const app = pluginApps(config).find(({ path }) => opens(page)(path));

      // Strangers' screens run in a closed frame, which gets its own session.
      if (!app || frame) continue;

      // One that fails is tried again, and explained, by the page itself.
      client.query(pluginPageQuery(remotes, remote, app.name)).catch(() => undefined);

      if (plugin) loadPluginSession(plugin);
    }
  });

  useEffect(() => {
    let near: string | null = null;
    let stay: ReturnType<typeof setTimeout> | undefined;

    const onNear = ({ target }: Event) => {
      const page = pageAt(target);

      if (page === near) return;

      near = page;
      clearTimeout(stay);

      if (page) stay = setTimeout(() => load(page), STAYS_MS);
    };

    // A menu focuses its first item as it opens; only the keyboard's focus is on its way somewhere.
    const onFocus = (event: Event) => {
      if (event.target instanceof Element && event.target.matches(':focus-visible')) onNear(event);
    };

    const onPress = ({ target }: Event) => {
      const page = pageAt(target);

      if (page) load(page);
    };

    document.addEventListener('pointerover', onNear);
    document.addEventListener('focusin', onFocus);
    document.addEventListener('pointerdown', onPress);

    return () => {
      clearTimeout(stay);
      document.removeEventListener('pointerover', onNear);
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('pointerdown', onPress);
    };
  }, []);
};
