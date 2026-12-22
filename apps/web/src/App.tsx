import { useQuery, QueryClientProvider } from '@tanstack/react-query';
import { Button, Spinner, Toaster } from 'erxes-ui';
import { useQueryState } from 'nuqs';
import { NuqsAdapter } from 'nuqs/adapters/react-router/v7';
import { Suspense } from 'react';
import { I18nextProvider } from 'react-i18next';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { CrashBoundary } from '~/components/CrashBoundary';
import { orpc, workspaceOrgId, isApiError, messageOf } from '@erxes/core-contract/client';
import { paths } from '~/lib/paths';
import { lazyNamed } from '~/lib/lazyNamed';
import { queryClient } from '~/lib/queryClient';
import { ThemeEffect } from '~/modules/app/ThemeEffect';
import {
  isSignedOut,
  SessionProvider,
  useSessionQuery,
  useSetupStatus,
} from '~/modules/auth/session';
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

const RegisterPage = lazyNamed(() => import('~/modules/auth/RegisterPage'), 'RegisterPage');
const ProfilePage = lazyNamed(() => import('~/modules/personal/ProfilePage'), 'ProfilePage');
const SetupPage = lazyNamed(() => import('~/modules/auth/SetupPage'), 'SetupPage');

const ForgotPasswordPage = lazyNamed(
  () => import('~/modules/auth/AccountLinkPages'),
  'ForgotPasswordPage',
);

const ResetPasswordPage = lazyNamed(
  () => import('~/modules/auth/AccountLinkPages'),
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

/** Signed out: create the first organisation on a new installation, else sign in. */
const SignedOut = () => {
  const setup = useSetupStatus(true);

  if (setup.isPending) return <FullScreenSpinner />;

  if (setup.isError) {
    return <FullScreenError error={setup.error} onRetry={() => void setup.refetch()} />;
  }

  if (setup.data.required) return <SetupPage />;

  return (
    <Routes>
      <Route path={paths.forgotPassword} element={<ForgotPasswordPage />} />
      {setup.data.registration && <Route path={paths.register} element={<RegisterPage />} />}
      <Route
        path="*"
        element={
          <SignInPage registration={setup.data.registration} multiOrg={setup.data.multiOrg} />
        }
      />
    </Routes>
  );
};

/** Signed in → the app; signed out → sign-in. */
const PersonalScreen = () => {
  const query = useQuery(
    orpc.personal.get.queryOptions({ retry: false, refetchOnWindowFocus: 'always' }),
  );

  if (query.isPending) return <FullScreenSpinner />;

  if (isSignedOut(query.error)) return <SignedOut />;

  if (isApiError(query.error, 'NOT_ENABLED')) return <a href={paths.home}>Open erxes</a>;

  if (query.isError)
    return <FullScreenError error={query.error} onRetry={() => void query.refetch()} />;

  return <ProfilePage person={query.data} />;
};

const Screen = () => {
  const { pathname } = useLocation();

  if (
    !workspaceOrgId &&
    (pathname === paths.personal.root || pathname.startsWith(paths.personal.root + '/'))
  )
    return <PersonalScreen />;

  return <WorkspaceScreen />;
};

const WorkspaceScreen = () => {
  const { pathname } = useLocation();
  const session = useSessionQuery();
  const [next] = useQueryState('next');

  if (LINK_PAGES.has(pathname)) return <LinkPage pathname={pathname} />;

  if (session.isPending) return <FullScreenSpinner />;

  if (isSignedOut(session.error)) return <SignedOut />;

  if (isApiError(session.error, 'WORKSPACE_UNAVAILABLE'))
    return workspaceOrgId ? <WorkspaceUnavailable /> : <PersonalScreen />;

  if (session.isError) {
    return <FullScreenError error={session.error} onRetry={() => void session.refetch()} />;
  }

  // Signed in on the way to "Sign in with erxes": continue to the app that asked.

  if (next?.startsWith('/core/v1/oauth/authorize?')) {
    window.location.assign(next);

    return <FullScreenSpinner />;
  }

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
