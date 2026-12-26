import type { ApiKey } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import {
  IconApps,
  IconKey,
  IconPlus,
  IconRobot,
  IconUser,
  IconWorldWww,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, DropdownMenu, Empty, RecordTable, Select } from 'erxes-ui';
import { parseAsBoolean, parseAsStringLiteral, useQueryState } from 'nuqs';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { QueryState } from '~/components/QueryState';
import { paths } from '~/lib/paths';
import { useCan } from '~/modules/auth/session';
import { apiKeyColumns } from './apiKeyColumns';
import { NewPortalKey, PortalKeys } from './keys/PortalKeys';
import { useKeyPlugins } from './keys/useKeyPlugins';
import { SettingsActions } from '../components/SettingsPage';

const NoKeys = ({ title, description }: { title: string; description: string }) => (
  <Empty>
    <Empty.Header>
      <Empty.Media variant="icon">
        <IconKey />
      </Empty.Media>
      <Empty.Title>{title}</Empty.Title>
      <Empty.Description>{description}</Empty.Description>
    </Empty.Header>
  </Empty>
);

const KeyTable = ({
  keys,
  everyone,
  plugins,
}: {
  keys: ApiKey[];
  everyone: boolean;
  plugins: boolean;
}) => {
  const { t } = useTranslation('settings', { keyPrefix: 'api-keys' });

  return (
    <RecordTable.Provider
      key={`${everyone}-${plugins}`}
      columns={apiKeyColumns(t, { everyone, plugins })}
      data={keys}
      className="m-3"
      tableId={plugins ? 'core_plugin_api_keys' : 'core_api_keys'}
    >
      <RecordTable.CursorProvider
        dataLength={keys.length}
        hasNextPage={false}
        hasPreviousPage={false}
      >
        <RecordTable>
          <RecordTable.Header />
          <RecordTable.Body>
            <RecordTable.RowList />
          </RecordTable.Body>
        </RecordTable>
      </RecordTable.CursorProvider>
    </RecordTable.Provider>
  );
};

/**
 * Keys that act within their maker's rules: team members' own, or with `plugins` the ones a
 * plugin's agents act by.
 */
const MemberKeys = ({ show }: { show: 'members' | 'plugins' | 'apps' }) => {
  const { t } = useTranslation('settings', { keyPrefix: 'api-keys' });
  const can = useCan();
  const keys = useQuery(orpc.apiKeys.list.queryOptions());
  const plugins = show === 'plugins';

  const shown = (data: ApiKey[]) =>
    data.filter((key) =>
      show === 'apps'
        ? key.type === 'oauth'
        : key.type === 'api' && Boolean(key.plugin) === plugins,
    );

  return (
    <QueryState
      query={keys}
      className="py-12"
      isEmpty={({ data }) => !shown(data).length}
      empty={
        show === 'apps' ? (
          <NoKeys
            title={t('apps-empty', 'No OAuth apps yet')}
            description={t('apps-empty-description', 'Members connect an app themselves.')}
          />
        ) : plugins ? (
          <NoKeys
            title={t('plugins-empty', 'No plugin AI employee keys yet')}
            description={t('plugins-empty-description', 'A plugin’s AI employees act by one.')}
          />
        ) : (
          <NoKeys
            title={t('empty', 'No API keys yet')}
            description={t(
              'empty-description',
              'Scripts and other systems call the API with a key.',
            )}
          />
        )
      }
    >
      {({ data }) => (
        <KeyTable keys={shown(data)} everyone={can('api_keys.manage')} plugins={plugins} />
      )}
    </QueryState>
  );
};

const KEY_TABS = ['members', 'plugins', 'apps', 'portal'] as const;

type KeyTab = (typeof KEY_TABS)[number];

/** Whose keys the list shows. */
const KindSelect = ({
  kinds,
  value,
  onChange,
}: {
  kinds: KeyTab[];
  value: KeyTab;
  onChange: (kind: KeyTab) => void;
}) => {
  const { t } = useTranslation('settings', { keyPrefix: 'api-keys' });

  const labels = {
    members: t('tab-members', 'Team member keys'),
    plugins: t('tab-plugins', 'Plugin AI employee keys'),
    apps: t('tab-apps', 'OAuth apps'),
    portal: t('tab-portal', 'Portal keys'),
  };

  return (
    <Select
      value={value}
      onValueChange={(next) => {
        const picked = kinds.find((kind) => kind === next);

        if (picked) onChange(picked);
      }}
    >
      <Select.Trigger className="w-48" aria-label={t('kind', 'Kind of key')}>
        <Select.Value>{labels[value]}</Select.Value>
      </Select.Trigger>
      <Select.Content>
        {kinds.map((kind) => (
          <Select.Item key={kind} value={kind}>
            {labels[kind]}
          </Select.Item>
        ))}
      </Select.Content>
    </Select>
  );
};

/** Create key: a team member key or a plugin agents' key (their own page), or a portal's key (a dialog). */
const CreateKey = ({ onPortalKey }: { onPortalKey: () => void }) => {
  const { t } = useTranslation('settings', { keyPrefix: 'api-keys' });
  const can = useCan();
  const navigate = useNavigate();
  const { withAgents } = useKeyPlugins();

  if (!can('api_keys.create') && !can('portals.manage')) return null;

  return (
    <DropdownMenu>
      <DropdownMenu.Trigger render={<Button />}>
        <IconPlus />
        {t('add', 'Create key')}
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="end" className="w-72">
        {can('api_keys.create') && (
          <DropdownMenu.Item onClick={() => void navigate(paths.settings.apiKeyNew)}>
            <IconUser />
            <span>
              <span className="block">{t('member-key', 'Team member key')}</span>
              <span className="block text-xs text-muted-foreground">
                {t('member-key-help', 'Scripts and systems that work as you, within rules')}
              </span>
            </span>
          </DropdownMenu.Item>
        )}
        {can('api_keys.create') &&
          withAgents.map((plugin) => (
            <DropdownMenu.Item
              key={plugin.name}
              onClick={() => void navigate(paths.settings.apiKeyNewFor(plugin.name))}
            >
              <IconRobot />
              <span className="min-w-0">
                <span className="block truncate">
                  {t('plugin-key', '{{plugin}} AI employees key', { plugin: plugin.title })}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {t('plugin-key-help', 'Its AI employees act by it, within rules')}
                </span>
              </span>
            </DropdownMenu.Item>
          ))}
        {can('api_keys.create') && (
          <DropdownMenu.Item onClick={() => void navigate(paths.settings.oauthAppNew)}>
            <IconApps />
            <span>
              <span className="block">{t('oauth-app', 'OAuth app')}</span>
              <span className="block text-xs text-muted-foreground">
                {t('oauth-app-help', 'Members connect it and it works as each of them')}
              </span>
            </span>
          </DropdownMenu.Item>
        )}
        {can('portals.manage') && (
          <DropdownMenu.Item onClick={onPortalKey}>
            <IconWorldWww />
            <span>
              <span className="block">{t('portal-key', 'Portal key')}</span>
              <span className="block text-xs text-muted-foreground">
                {t('portal-key-help', 'A portal’s apps or server, for what its customers may see')}
              </span>
            </span>
          </DropdownMenu.Item>
        )}
      </DropdownMenu.Content>
    </DropdownMenu>
  );
};

/**
 * The kind of key shown, named in the address (`?tab=`): plugin agents' keys once a plugin with agents is installed or a key is left from
 * one, portal keys for those who manage portals.
 */
const useKeyTab = () => {
  const can = useCan();

  const [chosen, setTab] = useQueryState(
    'tab',
    parseAsStringLiteral(KEY_TABS).withDefault('members').withOptions({ history: 'replace' }),
  );

  const keys = useQuery(orpc.apiKeys.list.queryOptions());
  const { withAgents } = useKeyPlugins();

  const pluginKeys =
    withAgents.length > 0 || Boolean(keys.data?.data.some((key) => key.plugin !== null));

  const portalKeys = can('portals.manage');
  const appKeys = Boolean(keys.data?.data.some((key) => key.type === 'oauth'));
  const shown = { members: true, plugins: pluginKeys, apps: appKeys, portal: portalKeys };

  return {
    tab: shown[chosen] ? chosen : 'members',
    setTab: (tab: KeyTab) => void setTab(tab),
    kinds: KEY_TABS.filter((kind) => shown[kind]),
    portalKeys,
  };
};

/**
 * Settings › API keys: team member keys, which act as their maker within rules, the keys a
 * plugin's agents act by, within the same rules, and customer keys, which a portal's server uses
 * for what its customers may see.
 */
export const ApiKeysPage = () => {
  const { t } = useTranslation('settings', { keyPrefix: 'api-keys' });
  const { tab, setTab, kinds, portalKeys } = useKeyTab();
  const [creating, setCreating] = useQueryState('new', parseAsBoolean.withDefault(false));
  const [secret, setSecret] = useState<string | null>(null);

  return (
    <>
      <SettingsActions>
        {kinds.length > 1 && <KindSelect kinds={kinds} value={tab} onChange={setTab} />}
        <CreateKey onPortalKey={() => void setCreating(true)} />
      </SettingsActions>
      {tab === 'portal' ? (
        <PortalKeys
          secret={secret}
          empty={
            <NoKeys
              title={t('portal-empty', 'No portal keys yet')}
              description={t(
                'portal-empty-description',
                'A portal’s web and mobile apps, or its server, call its plugins with one, for what customers and visitors may see.',
              )}
            />
          }
        />
      ) : (
        <MemberKeys key={tab} show={tab} />
      )}
      {portalKeys && (
        <NewPortalKey
          open={creating}
          onOpenChange={(open) => void setCreating(open)}
          onCreated={(made) => {
            setSecret(made.kind === 'secret' ? made.secret : null);
            setTab('portal');
          }}
        />
      )}
    </>
  );
};
