import type { PersonalIdentity } from '@erxes/core-contract';
import { AppLayout, Spinner } from 'erxes-ui';
import { Suspense, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, Route, Routes } from 'react-router-dom';
import { CrashBoundary } from '~/components/CrashBoundary';
import { lazyNamed } from '~/lib/lazyNamed';
import { paths } from '~/lib/paths';
import { FramedShell } from '~/modules/app/FramedShell';
import { useNotificationAlerts } from '~/modules/notifications/useNotificationAlerts';
import { type WorkspaceState, WorkspacesContext } from '~/modules/workspaces/workspaces';
import { AccountPage } from './Account';
import { PersonalTopBar } from './PersonalTopBar';
import { ProfileSidebar } from './ProfileSidebar';
import { WorkspacesPage } from './Spaces';

// The heavier pages load on their first visit: the assistant draws its avatar and chat, the
// preferences preview every layout, integrations list every provider.
const AssistantPage = lazyNamed(() => import('./Chat'), 'AssistantPage');

const NotificationsPage = lazyNamed(
  () => import('~/modules/notifications/NotificationsPage'),
  'NotificationsPage',
);

const PreferencesPage = lazyNamed(() => import('./Preferences'), 'PreferencesPage');
const SecurityPage = lazyNamed(() => import('./Security'), 'SecurityPage');
const IntegrationsPage = lazyNamed(() => import('./Connections'), 'IntegrationsPage');
const MemoryPage = lazyNamed(() => import('./Memory'), 'MemoryPage');
const ServerPage = lazyNamed(() => import('~/modules/extensions/ServerPage'), 'ServerPage');

const p = paths.personal;

/**
 * The person's organisations as the bar reads them on Profile: every one of them
 * reachable, none of them this page's.
 */
const workspacesOf = (person: PersonalIdentity): WorkspaceState => ({
  personal: true,
  // As `workspaces.list` names it for a person: their first workspace, so tabs stay theirs.
  homeOrgId: person.organizations[0]?.orgId ?? '',
  organizations: person.organizations,
  current: null,
});

/** The person's language, as every workspace opens in it. */
const usePersonLanguage = (language: string | null) => {
  const { i18n } = useTranslation();

  useEffect(() => {
    if (language && language !== i18n.language) void i18n.changeLanguage(language);
  }, [language, i18n]);
};

const ProfileRoutes = ({ person }: { person: PersonalIdentity }) => (
  <Routes>
    <Route path={p.root} element={<AccountPage person={person} />} />
    <Route path={p.notifications} element={<NotificationsPage />} />
    <Route path={p.security} element={<SecurityPage />} />
    <Route path={p.preferences} element={<PreferencesPage person={person} />} />
    <Route path={p.integrations} element={<IntegrationsPage person={person} />} />
    <Route path={p.assistant} element={<AssistantPage person={person} />} />
    <Route path={p.notes} element={<MemoryPage />} />
    <Route path={p.workspaces} element={<WorkspacesPage person={person} />} />
    <Route
      path={`${paths.server}/:extension/:page`}
      element={<ServerPage pages={person.serverPages} />}
    />
    <Route path="*" element={<Navigate to={p.root} replace />} />
  </Routes>
);

/** The notifications of every workspace, live, as in a workspace; inside the context they read. */
const Alerts = () => {
  useNotificationAlerts();

  return null;
};

/**
 * `/profile`: the person's own account, outside every organisation. The same frame and top
 * bar as a workspace, in the layout they chose, with Profile's pages in an app sidebar.
 */
export const ProfilePage = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');

  usePersonLanguage(person.language);

  return (
    <WorkspacesContext value={workspacesOf(person)}>
      <Alerts />
      <FramedShell
        appearance={person.appearance}
        renderBar={(place) => <PersonalTopBar person={person} {...place} />}
      >
        <main
          id="main-content"
          tabIndex={-1}
          className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background outline-none"
        >
          <AppLayout id="profile" title={t('account')} sidebar={<ProfileSidebar person={person} />}>
            <CrashBoundary scope="page">
              <Suspense fallback={<Spinner area="lg" />}>
                <ProfileRoutes person={person} />
              </Suspense>
            </CrashBoundary>
          </AppLayout>
        </main>
      </FramedShell>
    </WorkspacesContext>
  );
};
