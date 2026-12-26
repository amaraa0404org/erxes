import type { Plugin } from '@erxes/core-contract';
import { IconApps } from '@tabler/icons-react';
import { IconComponent, IconsProvider } from 'erxes-ui';
import type { ComponentType } from 'react';
import type { LoadedPlugin } from './types';

const icons = new Map<string, ComponentType<{ className?: string }>>();

/** The icon a manifest names (`notes`), as a component that stays the same between renders. */
export const hostedIcon = (name: string) => {
  const known = icons.get(name);

  if (known) return known;

  const component = `Icon${name
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('')}`;

  const HostedIcon = ({ className }: { className?: string }) => (
    <IconsProvider>
      <IconComponent name={component} fallback={IconApps} className={className} />
    </IconsProvider>
  );

  icons.set(name, HostedIcon);

  return HostedIcon;
};

const NOTHING_ELSE = {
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

/**
 * An installed plugin whose screens run in a closed frame, as the app menu, Home and the routes
 * know plugins. Read from its manifest alone: nothing of the plugin's loads into erxes.
 */
export const hostedPlugin = ({ name, manifest, installation, publisher }: Plugin) => {
  const frame = manifest?.frame;
  const [first] = frame?.pages ?? [];

  if (!publisher || !frame || !first || installation?.status !== 'active') return [];

  const plugin: LoadedPlugin = {
    // No remote's name has a colon, so it is never mistaken for one.
    remote: `frame:${name}`,
    plugin: name,
    title: manifest.title,
    config: { name, path: name, icon: hostedIcon(first.icon), ...NOTHING_ELSE },
    frame,
  };

  return [plugin];
};
