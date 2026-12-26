import { type Icon, IconPuzzle } from '@tabler/icons-react';
import { type ComponentType, createContext, type PropsWithChildren, use } from 'react';
import { hostedIcon } from '~/modules/plugins/hostedPlugin';
import { usePlugins } from '~/modules/plugins/usePlugins';
import { useWorkspaces } from '~/modules/workspaces/workspaces';

type PluginIcon = Icon | ComponentType<{ className?: string }>;

/** An icon picked by what it stands for. */
export const Picture = ({ of: Drawn, className }: { of: PluginIcon; className?: string }) => (
  <Drawn className={className} />
);

/** The icons of the plugins loaded on this page, by every name each may notify under. */
const LoadedIcons = createContext(new Map<string, PluginIcon>());

const FromPlugins = ({ children }: PropsWithChildren) => {
  const { plugins } = usePlugins();
  const icons = new Map<string, PluginIcon>();

  for (const { config, plugin, remote } of plugins) {
    const { icon, name, path } = config;

    if (!icon) continue;

    // `hr` is the plugin of the remote `hr_ui`, whose app may be at another path.
    for (const known of [plugin, name, remote.replace(/_ui$/, ''), path.replace(/^\/+|\/+$/g, '')])
      if (known) icons.set(known.toLowerCase(), icon);
  }

  return <LoadedIcons value={icons}>{children}</LoadedIcons>;
};

/** Gives the lists under it the plugins' own icons. On Profile no plugin loads: the names do. */
export const PluginIcons = ({ children }: PropsWithChildren) =>
  useWorkspaces()?.current === null ? children : <FromPlugins>{children}</FromPlugins>;

/** A plugin's icon: the loaded one, else the one its manifest names, else a puzzle piece. */
export const usePluginIcon = () => {
  const loaded = use(LoadedIcons);

  return (source: string, named: string | null): PluginIcon =>
    loaded.get(source.toLowerCase()) ?? (named ? hostedIcon(named) : IconPuzzle);
};
