import type { TListViews } from 'erxes-ui';
import { lazyNamed } from 'erxes-ui';

/** Saved views for plugins' lists, loaded when a list with a record type first shows. */
export const LIST_VIEWS: TListViews = {
  Tabs: lazyNamed(() => import('./PluginListViews'), 'PluginViewTabs'),
  Changes: lazyNamed(
    async () => ({ Changes: (await import('./PluginListViews')).PluginViewChanges }),
    'Changes',
  ),
};
