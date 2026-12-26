import { Spinner } from 'erxes-ui';
import { useQuery } from '@tanstack/react-query';
import { BranchHost } from '~/modules/branch/BranchHost';
import { HostedPluginPage } from './HostedPluginPage';
import { PluginBoundary, PluginError } from './PluginBoundary';
import { loadedPluginComponent, loadPluginComponent, type PluginRemote } from './remotes';
import type { LoadedPlugin } from './types';

interface PluginPageProps {
  plugin: LoadedPlugin;
  /** Every plugin's remote: a plugin may load from another. */
  remotes: PluginRemote[];
  module: string;
}

/** Renders a plugin app's page module (`./<module>`) under its `/<path>/*`; the plugin draws its own sidebar. */
const RemotePluginPage = ({ plugin, remotes, module }: PluginPageProps) => {
  const { remote } = plugin;

  // Module Federation loading, not an API call: keyed by the module it loads.
  const page = useQuery({
    queryKey: ['plugin-page', remote, module],
    queryFn: () => loadPluginComponent(remotes, remote, module),
    initialData: () => loadedPluginComponent(remote, module),
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
  });

  if (page.error && !page.isFetching) {
    return (
      <PluginError
        name={plugin.config.name}
        title={`${plugin.config.name} is not available`}
        error={page.error}
        onRetry={() => void page.refetch()}
      />
    );
  }

  const Page = page.data;

  if (!Page) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner />
      </div>
    );
  }

  return (
    <PluginBoundary name={plugin.config.name}>
      <Page />
    </PluginBoundary>
  );
};

/** A plugin app's pages: its own code, or its screens in a closed frame. */
export const PluginPage = ({ plugin, remotes, module }: PluginPageProps) => (
  <BranchHost>
    {plugin.frame && plugin.plugin ? (
      <HostedPluginPage
        name={plugin.plugin}
        title={plugin.title ?? plugin.plugin}
        screens={plugin.frame}
      />
    ) : (
      <RemotePluginPage plugin={plugin} remotes={remotes} module={module} />
    )}
  </BranchHost>
);
