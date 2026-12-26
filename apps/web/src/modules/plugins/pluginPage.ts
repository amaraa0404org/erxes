import { queryOptions, useQueryClient } from '@tanstack/react-query';
import { pluginApps, pluginBasePath } from './pluginConfig';
import { loadedPluginComponent, loadPluginComponent, type PluginRemote } from './remotes';
import { usePlugins } from './usePlugins';

/** A plugin's page module: Module Federation loading, not an API call, keyed by the module. */
export const pluginPageQuery = (remotes: PluginRemote[], remote: string, module: string) =>
  queryOptions({
    queryKey: ['plugin-page', remote, module],
    queryFn: () => loadPluginComponent(remotes, remote, module),
    initialData: () => loadedPluginComponent(remote, module),
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
  });

/** Loads the page at `path` ahead of the click, when it is a plugin's. */
export const useLoadPluginAhead = () => {
  const client = useQueryClient();
  const { plugins, remotes } = usePlugins();

  return (path: string) => {
    for (const { remote, frame, config } of plugins) {
      const app = pluginApps(config).find(
        (candidate) => pluginBasePath(candidate.path) === pluginBasePath(path),
      );

      // One that fails is tried again, and explained, by the page itself.
      if (app && !frame)
        client.query(pluginPageQuery(remotes, remote, app.name)).catch(() => undefined);
    }
  };
};
