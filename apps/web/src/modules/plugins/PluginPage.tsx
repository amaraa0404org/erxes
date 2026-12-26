import { Spinner } from 'erxes-ui';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { BranchHost } from '~/modules/branch/BranchHost';
import { HostedPluginPage } from './HostedPluginPage';
import { PluginBoundary, PluginError } from './PluginBoundary';
import { pluginApps, pluginBasePath } from './pluginConfig';
import { useKeepPluginFiles } from './pluginFiles';
import { pluginPageQuery } from './pluginPage';
import type { PluginRemote } from './remotes';
import type { LoadedPlugin } from './types';

interface PluginPageProps {
  plugin: LoadedPlugin;
  /** Every plugin's remote: a plugin may load from another. */
  remotes: PluginRemote[];
  module: string;
}

/** Renders a plugin app's page module (`./<module>`) under its `/<path>/*`; the plugin draws its own sidebar. */
const RemotePluginPage = ({ plugin, remotes, module }: PluginPageProps) => {
  const { t } = useTranslation('common', { keyPrefix: 'plugin-error' });
  const { remote } = plugin;

  const page = useQuery(pluginPageQuery(remotes, remote, module));
  const app = pluginApps(plugin.config).find(({ name }) => name === module);

  useKeepPluginFiles(
    pluginBasePath(app?.path ?? plugin.config.path),
    remotes.find(({ name }) => name === remote)?.entry,
    Boolean(page.data),
  );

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
