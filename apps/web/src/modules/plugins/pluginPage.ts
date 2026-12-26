import { queryOptions } from '@tanstack/react-query';
import { loadedPluginComponent, loadPluginComponent, type PluginRemote } from './remotes';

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
