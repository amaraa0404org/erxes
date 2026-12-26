import { IconPlug, IconSearch } from '@tabler/icons-react';
import { messageOf } from '@erxes/core-contract/client';
import { Button, InputGroup, ScrollArea, Spinner } from 'erxes-ui';
import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { useCan } from '~/modules/auth/session';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { BrowseIntegrations, useSections } from './BrowseIntegrations';
import { CATEGORIES } from './catalog';
import { useMayOpenIntegrations } from './useMayOpenIntegrations';
import { ConnectedIntegrations, useConnected } from './ConnectedIntegrations';
import { SettingsActions } from '../components/SettingsPage';

const TABS = ['connected', 'browse'] as const;

const Search = ({ value, onChange }: { value: string; onChange: (q: string) => void }) => {
  const { t } = useTranslation('settings', { keyPrefix: 'integrations' });

  return (
    <InputGroup className="h-8 w-full sm:w-64">
      <InputGroup.Addon>
        <IconSearch className="pointer-events-none size-3.5" />
      </InputGroup.Addon>
      <InputGroup.Input
        type="search"
        placeholder={t('search', 'Search integrations…')}
        aria-label={t('search', 'Search integrations…')}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </InputGroup>
  );
};

const LoadFailed = ({ listed }: { listed: ReturnType<typeof useSections>['listed'] }) => {
  const { t } = useTranslation('settings', { keyPrefix: 'integrations' });

  if (!listed.isError) return null;

  return (
    <div role="alert" className="flex items-center gap-3 rounded-lg border p-3 text-sm">
      <span className="flex-1 text-destructive-text">
        {t('load-failed', 'Could not load the integrations: {{message}}', {
          message: messageOf(listed.error),
        })}
      </span>
      <Button variant="outline" size="sm" onClick={() => void listed.refetch()}>
        {t('retry', 'Retry')}
      </Button>
    </div>
  );
};

const Integrations = () => {
  const location = useLocation();

  const [params, setParams] = useQueryStates(
    {
      q: parseAsString,
      category: parseAsStringLiteral(CATEGORIES),
      tab: parseAsStringLiteral(TABS),
    },
    { history: 'replace' },
  );

  const search = params.q ?? '';
  const sections = useSections(search, params.category);
  const connected = useConnected(search);
  const { tab } = params;

  // The address without a tab, as the menu links it: what is connected, or the catalog.
  if (!tab && !connected.pending) {
    const query = new URLSearchParams(location.search);

    query.set('tab', connected.count ? 'connected' : 'browse');

    return <Navigate to={{ search: query.toString() }} replace />;
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <Search value={search} onChange={(q) => void setParams({ q: q || null })} />
      <LoadFailed listed={sections.listed} />
      {tab === null && <Spinner area="lg" />}
      {tab === 'connected' && (
        <ConnectedIntegrations
          connected={connected}
          onBrowse={() => void setParams({ tab: 'browse' })}
        />
      )}
      {tab === 'browse' && (
        <BrowseIntegrations
          sections={sections}
          onCategory={(category) => void setParams({ category })}
        />
      )}
    </div>
  );
};

/** Settings › Integrations: what the organisation has connected, and the catalog of services. */
export const IntegrationsSettingsPage = () => {
  const { t } = useTranslation('settings', { keyPrefix: 'integrations' });
  const can = useCan();
  const orgOnly = useWorkspaces()?.personal === true;
  const mcp = orgOnly ? can('assistant.manage') : can('assistant.chat');

  if (!useMayOpenIntegrations()) return <Navigate to={paths.settings.root} replace />;

  return (
    <>
      {mcp && (
        <SettingsActions>
          <Button
            variant="outline"
            nativeButton={false}
            render={<Link to={paths.settings.assistantConnectors} />}
          >
            <IconPlug />
            {t('mcp-connectors', 'MCP connectors')}
          </Button>
        </SettingsActions>
      )}
      <ScrollArea className="flex-1">
        <Integrations />
      </ScrollArea>
    </>
  );
};
