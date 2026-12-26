import { Spinner } from 'erxes-ui';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { BranchHost } from '~/modules/branch/BranchHost';
import { HostedPluginPage } from './HostedPluginPage';
import { PluginBoundary, PluginError } from './PluginBoundary';
import { loadedPluginComponent, loadPluginComponent } from './remotes';
import type { LoadedPlugin } from './types';

/** Renders a plugin app's page module (`./<module>`) under its `/<path>/*`; the plugin draws its own sidebar. */
const RemotePluginPage = ({ plugin, module }: { plugin: LoadedPlugin; module: string }) => {
  const { t } = useTranslation('common', { keyPrefix: 'plugin-error' });
  const { remote } = plugin;

  // Module Federation loading, not an API call: keyed by the module it loads.
  const page = useQuery({
    queryKey: ['plugin-page', remote, module],
    queryFn: () => loadPluginComponent(remote, module),
    initialData: () => loadedPluginComponent(remote, module),
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
  });

  if (page.error && !page.isFetching) {
    return (
      <PluginError
        name={plugin.config.name}
        title={t('unavailable', {
          name: plugin.config.name,
          defaultValue: `${plugin.config.name} is not available`,
        })}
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
export const PluginPage = ({ plugin, module }: { plugin: LoadedPlugin; module: string }) => (
  <BranchHost>
    {plugin.frame && plugin.plugin ? (
      <HostedPluginPage
        name={plugin.plugin}
        title={plugin.title ?? plugin.plugin}
        screens={plugin.frame}
      />
    ) : (
      <RemotePluginPage plugin={plugin} module={module} />
    )}
  </BranchHost>
);
