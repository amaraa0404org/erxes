import {
  connectionUseScope,
  type Plugin,
  type PluginPrice,
  pluginReadScope,
  type SubscriptionInfo,
} from '@erxes/core-contract';
import type { StorePlugin } from '@erxes/extension';
import { IconApps } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { pluginApps, pluginBasePath } from '~/modules/plugins/pluginConfig';
import { usePluginText } from '~/modules/plugins/pluginText';
import { usePlugins } from '~/modules/plugins/usePlugins';

/** Each scope in words: core's, a read of another plugin's API, or a connection it uses. */
const useScopeLabel = () => {
  const { t } = useTranslation('marketplace');

  return ({ manifest }: Plugin, scope: string) => {
    for (const read of manifest?.pluginReads ?? []) {
      const permission = read.permissions.find((item) => pluginReadScope(item) === scope);

      if (permission)
        return t('scope.reads', { permission, plugin: read.plugin, reason: read.reason });
    }

    const use = manifest?.connections?.find(
      (item) => connectionUseScope(item.integration) === scope,
    );

    if (use) return t('scope.uses', { integration: use.integration, reason: use.reason });

    return t(`scope.${scope.replace(':', '-')}`, scope);
  };
};

/** `Salon & Clinic` → `salon-clinic`. */
const slugOf = (title: string) =>
  title
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-|-$/g, '');

/**
 * What a plugin is for and how to start with it. The plugin's own translation of its description
 * wins; `guide` in the marketplace words, by the plugin's name or its title, fills in for one
 * that has none, and adds the first steps. A private plugin speaks for itself.
 */
const useDescription = () => {
  const text = usePluginText();
  const { t } = useTranslation('marketplace');

  return ({ name, manifest, publisher }: Plugin) => {
    const written = manifest?.description ?? '';
    const own = written && text(name, written);

    if (publisher !== null) return own;

    const guide = (part: 'about' | 'start', fallback: string) =>
      t([`guide.${name}.${part}`, `guide.${slugOf(manifest?.title ?? name)}.${part}`], fallback);

    return [own === written ? guide('about', written) : own, guide('start', '')]
      .filter(Boolean)
      .join(' ');
  };
};

/** Makes a plugin of this server ready to show: its words, icon, first page, access and plan. */
export const useStorePluginOf = (plan: SubscriptionInfo, prices?: Map<string, PluginPrice>) => {
  const { plugins: loaded } = usePlugins();
  const text = usePluginText();
  const labelOf = useScopeLabel();
  const descriptionOf = useDescription();
  const { t } = useTranslation('marketplace');

  return (plugin: Plugin): StorePlugin => {
    const { name, manifest, installation, requestedScopes, requestedSites } = plugin;
    const installed = installation?.status === 'active';
    const config = loaded.find((item) => item.plugin === name)?.config;
    const [app] = config ? pluginApps(config) : [];

    return {
      name,
      title: text(name, manifest?.title ?? name),
      description: descriptionOf(plugin),
      version: manifest?.version ?? null,
      countries: manifest?.countries ?? [],
      installed,
      needsApproval: plugin.needsApproval,
      isPrivate: plugin.publisher !== null,
      isByLink: plugin.byLink,
      sites: requestedSites,
      newSites:
        installed && plugin.publisher
          ? requestedSites.filter((site) => !installation.grantedSites.includes(site))
          : [],
      problem: plugin.stopped ? t('stopped') : (installation?.statusReason ?? null),
      plan: plan.plugins.find((item) => item.code === name) ?? null,
      price: prices?.get(name) ?? null,
      icon: config?.icon ?? IconApps,
      opens: installed && app ? pluginBasePath(app.path) : null,
      access: requestedScopes.map((scope) => ({
        scope,
        label: labelOf(plugin, scope),
        isNew: installed && !installation.grantedScopes.includes(scope),
      })),
    };
  };
};
