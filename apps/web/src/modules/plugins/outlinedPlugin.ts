import type { PluginOutline } from '@erxes/core-contract';
import { namedIcon } from './namedIcon';
import { pluginApps } from './pluginConfig';
import { pluginSettingsPath } from './pluginDataFields';
import type { LoadedPluginConfig } from './types';

/** What a plugin adds beside its apps, for one whose code isn't there. */
export const NOTHING_ELSE = {
  recordSections: [],
  recordTypes: [],
  relationTabs: [],
  recordExtensions: [],
  settings: [],
  integrations: [],
  dashboardWidgets: [],
  reports: [],
  assistantAgents: [],
  onboarding: { roles: [], businessKinds: [], goals: [] },
};

/** The `config` erxes works with until the plugin's own has loaded, from its manifest's outline. */
export const outlinedConfig = (name: string, outline: PluginOutline): LoadedPluginConfig => ({
  ...NOTHING_ELSE,
  name,
  path: outline.apps[0]?.path ?? name,
  icon: namedIcon(outline.icon),
  page: outline.apps.length > 0,
  modules: outline.apps.map((app) => ({ ...app, icon: namedIcon(app.icon) })),
  settings: outline.settings ? [{ path: outline.settings, label: 'Settings' }] : [],
});

const listed = (values: string[]) => values.toSorted().join(', ');

/**
 * Says in the console what a plugin's manifest and its `CONFIG` tell differently, for its author:
 * erxes draws the first until the second is there.
 */
export const compareWithOutline = (
  remote: string,
  outline: PluginOutline,
  config: LoadedPluginConfig,
) => {
  const apps = pluginApps(config);

  const pairs = {
    apps: [outline.apps, apps].map((list) =>
      listed(list.map(({ name, path }) => `${name} at ${path.replace(/^\/+|\/+$/g, '')}`)),
    ),
    settings: [outline.settings, pluginSettingsPath(config)].map((path) => path ?? 'none'),
    reports: [
      listed((outline.reports ?? []).map((permission) => permission ?? 'everybody')),
      listed(config.reports.map(({ permission }) => permission ?? 'everybody')),
    ],
    everyPage: [outline.everyPage ?? false, config.floatingWidget !== undefined].map(String),
  };

  for (const [key, [told, is]] of Object.entries(pairs)) {
    if (told !== is) {
      console.error(
        `[plugins] ${remote}: ui.outline.${key} in its manifest is "${told}", its CONFIG has "${is}"`,
      );
    }
  }

  if (config.checkAccess) {
    console.error(`[plugins] ${remote} has checkAccess, so its manifest must leave ui.outline out`);
  }
};
