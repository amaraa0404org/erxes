import { LoadingBoundary, Spinner } from 'erxes-ui';
import { type ReactNode } from 'react';
import { useQueryState } from 'nuqs';
import { Navigate, useLocation, useParams } from 'react-router-dom';
import { PageSpinner } from '~/components/PageSpinner';
import { paths } from '~/lib/paths';
import { type Integration, integrationPath, joinedTab, useIntegrations } from './catalog';
import { useMayOpenIntegrations } from './useMayOpenIntegrations';
import { ConnectionsIntegration } from './ConnectionsIntegration';
import { BanksIntegration } from './banks/BanksIntegration';
import { EbarimtIntegration } from './EbarimtIntegration';
import { ErxesAiIntegration } from './ErxesAiIntegration';
import { MsdIntegration } from './msdynamics/MsdIntegration';
import { PluginIntegration } from './PluginIntegration';

const OWN_PAGES = new Map<string, (integration: Integration) => ReactNode>([
  ['ebarimt', (integration) => <EbarimtIntegration integration={integration} />],
  ['msdynamics', (integration) => <MsdIntegration integration={integration} />],
  ...['khanbank-cgw', 'golomt-cgw', 'tdb-cgw'].map(
    (key) =>
      [key, (integration: Integration) => <BanksIntegration integration={integration} />] as const,
  ),
]);

/** A joined integration's old address (`frontline.meta?tab=accounts`): its tab on its host's page. */
const JoinedRedirect = ({
  host,
  joined,
}: {
  host: Integration;
  joined: Integration['joined'][number];
}) => {
  const [asked] = useQueryState('tab');
  const tab = asked ?? joined.tabs[0]?.value;

  return (
    <Navigate
      to={
        tab
          ? paths.settings.integrationTab(host.slug, joinedTab(joined, tab))
          : paths.settings.integration(host.slug)
      }
      replace
    />
  );
};

const KeyedPage = ({ slug }: { slug: string | undefined }) => {
  const { integrations, loading } = useIntegrations();
  const location = useLocation();
  const integration = integrations.find((item) => item.slug === slug);

  if (!integration) {
    for (const host of integrations) {
      const joined = host.joined.find((item) => item.slug === slug);

      if (joined) return <JoinedRedirect host={host} joined={joined} />;
    }

    return loading ? <PageSpinner /> : <Navigate to={paths.settings.integrations} replace />;
  }

  const { pathname } = location;
  const path = integrationPath(integration);

  // A gateway opened at its Integrations address, or a service at a gateway's: with its query,
  // which a sign-in elsewhere comes back with.
  if (pathname !== path)
    return <Navigate to={{ pathname: path, search: location.search }} replace />;

  if (integration.plugin) {
    return <PluginIntegration integration={integration} plugin={integration.plugin} />;
  }

  // On SaaS the platform holds Erxes AI's key: there is nothing to connect.
  if (integration.key === 'erxes' && !integration.keyed) {
    return <ErxesAiIntegration integration={integration} />;
  }

  const ownPage = OWN_PAGES.get(integration.key);

  return ownPage ? (
    ownPage(integration)
  ) : (
    <ConnectionsIntegration
      integration={integration}
      tabs={integration.tabs.map(({ value, label, component: Content }) => ({
        value,
        label,
        content: (
          <LoadingBoundary fallback={<Spinner />}>
            <Content />
          </LoadingBoundary>
        ),
      }))}
    />
  );
};

/**
 * Settings › Integrations › one, or Payments › one for a gateway: a plugin's tabs, the page an integration has of its own, or
 * its connections. An unknown one, or one the member may not open, goes to the catalog.
 */
export const IntegrationPage = () => {
  const { key } = useParams();

  if (!useMayOpenIntegrations()) return <Navigate to={paths.settings.root} replace />;

  return <KeyedPage slug={key} />;
};
