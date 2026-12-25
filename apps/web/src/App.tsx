import type { PersonalIdentity } from '@erxes/core-contract';
import { useQuery, QueryClientProvider } from '@tanstack/react-query';
import { Button, Spinner, Toaster } from 'erxes-ui';
import { useQueryState } from 'nuqs';
import { NuqsAdapter } from 'nuqs/adapters/react-router/v7';
import { type ReactNode, Suspense, useEffect } from 'react';
import { I18nextProvider } from 'react-i18next';
import { BrowserRouter, Navigate, useLocation } from 'react-router-dom';
import { CrashBoundary } from '~/components/CrashBoundary';
import { orpc, workspaceOrgId, isApiError, messageOf } from '@erxes/core-contract/client';
import { LANDING } from '~/lib/landing';
import { paths } from '~/lib/paths';
import { lazyNamed } from '~/lib/lazyNamed';
import { nextPageQuery } from '~/lib/nextPage';
import { queryClient } from '~/lib/queryClient';
import { useLastError } from '~/lib/useLastError';
import { ThemeEffect } from '~/modules/app/ThemeEffect';
import {
  isSignedOut,
  SessionProvider,
  useSessionQuery,
  useSetupStatus,
} from '~/modules/auth/session';
import { signInAddress } from '~/modules/auth/signInFlow';
import { isAuthorizeRequest } from '~/modules/workspaces/authorizeRequest';
import { WorkspaceGate } from '~/modules/workspaces/WorkspaceGate';
import { routerBasename } from '~/modules/workspaces/workspaces';
import { i18n } from './i18n';

// Sign-in is the first page signed out; the rarer pages load when needed. The app's code starts
// loading now, while the session is checked, since most visits are signed in.
const loadAppRoutes = () => import('~/modules/app/AppRoutes');

// A failed fetch shows where the app renders: `AppRoutes` loads it again there.
loadAppRoutes().catch(() => undefined);

const AppRoutes = lazyNamed(loadAppRoutes, 'AppRoutes');
const SignInPage = lazyNamed(() => import('~/modules/auth/SignInPage'), 'SignInPage');

const WorkspaceUnavailable = lazyNamed(
  () => import('~/modules/workspaces/WorkspaceUnavailable'),
  'WorkspaceUnavailable',
);

const WorkspaceChooser = lazyNamed(
  () =>
    import('~/modules/workspaces/WorkspaceChooser').then((module) => ({
      WorkspaceChooser: module.WorkspaceChooser,
    })),
  'WorkspaceChooser',
);

const FirstWorkspacePage = lazyNamed(
  () => import('~/modules/workspaces/FirstWorkspacePage'),
  'FirstWorkspacePage',
);

const ConnectWorkspacePage = lazyNamed(
  () => import('~/modules/workspaces/ConnectWorkspacePage'),
  'ConnectWorkspacePage',
);

const IntroducePage = lazyNamed(() => import('~/modules/auth/IntroducePage'), 'IntroducePage');

const ProfilePage = lazyNamed(() => import('~/modules/personal/ProfilePage'), 'ProfilePage');
const SetupPage = lazyNamed(() => import('~/modules/auth/SetupPage'), 'SetupPage');

const ResetPasswordPage = lazyNamed(
  () => import('~/modules/auth/ResetPasswordPage'),
  'ResetPasswordPage',
);

const AcceptInvitationPage = lazyNamed(
  () => import('~/modules/auth/AcceptInvitationPage'),
  'AcceptInvitationPage',
);

const ConfirmReplyToPage = lazyNamed(
  () => import('~/modules/auth/ConfirmReplyToPage'),
  'ConfirmReplyToPage',
);

/** A page a link from an email opens, signed in or not. */
const LinkPage = ({ pathname }: { pathname: string }) => {
  if (pathname === paths.resetPassword) return <ResetPasswordPage />;

  if (pathname === paths.acceptInvitation) return <AcceptInvitationPage />;

  if (pathname === paths.confirmReplyTo) return <ConfirmReplyToPage />;

  return null;
};

const LINK_PAGES = new Set<string>([
  paths.resetPassword,
  paths.acceptInvitation,
  paths.confirmReplyTo,
]);

const FullScreenSpinner = () => (
  <div className="flex h-svh items-center justify-center">
    <Spinner />
  </div>
);

const FullScreenError = ({ error, onRetry }: { error: Error; onRetry: () => void }) => (
  <div role="alert" className="flex h-svh flex-col items-center justify-center gap-3 text-sm">
    <p className="text-destructive-text">{messageOf(error)}</p>
    <Button variant="outline" onClick={onRetry}>
      Try again
    </Button>
  </div>
);

/** Loads `href` in place of this page, outside the router. */
const LoadPage = ({ href }: { href: string }) => {
  useEffect(() => window.location.replace(href), [href]);

  return <FullScreenSpinner />;
};

/** Signed out: create the first organisation on a new installation, else sign in on its one page. */
const SignedOut = () => {
  const setup = useSetupStatus(true);
  const { pathname, search } = useLocation();

  if (setup.isPending) return <FullScreenSpinner />;

  if (setup.isError) {
    return <FullScreenError error={setup.error} onRetry={() => void setup.refetch()} />;
  }

  if (setup.data.required) return <SetupPage />;

  // Sign-in is outside every organisation: under `/o/<orgId>/` the router doesn't reach it.
  if (routerBasename)
    return <LoadPage href={signInAddress(`${routerBasename}${pathname}${search}`)} />;

  if (pathname !== paths.signIn)
    return <Navigate to={signInAddress(`${pathname}${search}`)} replace />;

  return <SignInPage setup={setup.data} />;
};

/** On sign-in, signed in: on to the page they were going to, which a workspace or core may hold. */
const GoOn = ({ next }: { next: string }) =>
  /^\/(?:o|core)\//.test(next) ? (
    <LoadPage href={next} />
  ) : (
    <Navigate to={next} state={LANDING} replace />
  );

/** A page of the person's own, outside every workspace, once they are signed in. */
const PersonalScreen = ({ page }: { page: (person: PersonalIdentity) => ReactNode }) => {
  const query = useQuery(
    orpc.personal.get.queryOptions({ retry: false, refetchOnWindowFocus: 'always' }),
  );

  const error = useLastError(query);

  if (isSignedOut(error)) return <SignedOut />;

  if (query.isPending) return <FullScreenSpinner />;

  // A server of one organisation has no personal accounts: its member's profile is in Settings.
  if (isApiError(query.error, 'NOT_ENABLED')) {
    return <Navigate to={paths.settings.profile} replace />;
  }

  if (query.isError)
    return <FullScreenError error={query.error} onRetry={() => void query.refetch()} />;

  // They just signed up with an emailed code: it knows no name.
  if (!query.data.fullName) return <IntroducePage person={query.data} />;

  return page(query.data);
};

const profilePage = (person: PersonalIdentity) => <ProfilePage person={person} />;

/** In no workspace yet: the first one. In some that this page can't open unasked: pick one. */
const workspacesPage = (person: PersonalIdentity) =>
  person.organizations.length ? (
    <WorkspaceChooser organizations={person.organizations} />
  ) : (
    <FirstWorkspacePage person={person} />
  );

/** The pages of a person's own, outside every workspace. */
const isPersonalPage = (page: string) =>
  [paths.personal.root, paths.server].some((root) => page === root || page.startsWith(`${root}/`));

const Screen = () => {
  const { pathname } = useLocation();

  if (!workspaceOrgId && isPersonalPage(pathname)) return <PersonalScreen page={profilePage} />;

  return <WorkspaceScreen />;
};

/** An app's request, from a person in several workspaces: which one it gets. */
const connectPage = (next: string) => (person: PersonalIdentity) => (
  <ConnectWorkspacePage person={person} next={next} />
);

const WorkspaceScreen = () => {
  const { pathname } = useLocation();
  const session = useSessionQuery();
  const error = useLastError(session);
  const [next] = useQueryState('next', nextPageQuery.next);

  if (LINK_PAGES.has(pathname)) return <LinkPage pathname={pathname} />;

  if (isSignedOut(error)) return <SignedOut />;

  if (session.isPending) return <FullScreenSpinner />;

  const inNoWorkspace = isApiError(session.error, 'WORKSPACE_UNAVAILABLE');

  if (pathname === paths.signIn && (session.isSuccess || inNoWorkspace))
    return <GoOn next={next ?? paths.home} />;

  if (inNoWorkspace)
    return workspaceOrgId ? <WorkspaceUnavailable /> : <PersonalScreen page={workspacesPage} />;

  if (session.isError) {
    return <FullScreenError error={session.error} onRetry={() => void session.refetch()} />;
  }

  // An app asks to act as someone in several workspaces: core came back to ask which one it gets.
  if (!workspaceOrgId && pathname === paths.connect && isAuthorizeRequest(next))
    return <PersonalScreen page={connectPage(next)} />;

  return (
    <SessionProvider session={session.data}>
      <WorkspaceGate>
        <AppRoutes />
      </WorkspaceGate>
    </SessionProvider>
  );
};

export const App = () => (
  <QueryClientProvider client={queryClient}>
    <I18nextProvider i18n={i18n}>
      {/* Jotai runs on its default store, which i18n also reads the saved language from. */}
      {/* Under `/o/<orgId>/` every route and link is that organisation's. */}
      <BrowserRouter basename={routerBasename}>
        {/* Query state goes through the router (not shallow), so useLocation sees it and
              history state such as the side panel's tabs survives; a change adds a history entry. */}
        <NuqsAdapter defaultOptions={{ shallow: false, history: 'push' }}>
          <Toaster />
          <ThemeEffect />
          <CrashBoundary scope="app">
            <Suspense fallback={<FullScreenSpinner />}>
              <Screen />
            </Suspense>
          </CrashBoundary>
        </NuqsAdapter>
      </BrowserRouter>
    </I18nextProvider>
  </QueryClientProvider>
);
