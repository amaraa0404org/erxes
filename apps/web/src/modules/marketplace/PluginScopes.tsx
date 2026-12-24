import { connectionUseScope, type Plugin, pluginReadScope } from '@erxes/core-contract';
import { IconCheck, IconShieldPlus } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

/** Each scope in words: core's, a read of another plugin's API, or a connection it uses. */
const useScopeLabel = ({ manifest }: Plugin) => {
  const { t } = useTranslation('marketplace');

  return (scope: string) => {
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

/** What the plugin can do, or will be able to; scopes a new version asks for are marked. */
export const PluginScopes = ({ plugin }: { plugin: Plugin }) => {
  const { t } = useTranslation('marketplace');
  const labelOf = useScopeLabel(plugin);
  const installed = plugin.installation?.status === 'active';
  const granted = new Set(plugin.installation?.grantedScopes);

  if (!plugin.requestedScopes.length) return null;

  return (
    <section className="space-y-2">
      <h3 className="text-sm font-medium">{installed ? t('can') : t('will-be-able')}</h3>
      <ul className="space-y-1.5 text-sm text-muted-foreground">
        {plugin.requestedScopes.map((scope) => {
          const isNew = installed && !granted.has(scope);

          return (
            <li key={scope} className="flex items-start gap-2">
              {isNew ? (
                <IconShieldPlus className="mt-0.5 size-4 shrink-0 text-warning-text" />
              ) : (
                <IconCheck className="mt-0.5 size-4 shrink-0" />
              )}
              <span className={isNew ? 'text-warning-text' : ''}>
                {labelOf(scope)}
                {isNew && ` ${t('new-scope')}`}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
};
