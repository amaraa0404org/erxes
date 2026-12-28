import type { Session } from '@erxes/core-contract';
import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { forgetPerson, HostSessionProvider, useToast } from 'erxes-ui';
import type { ReactNode } from 'react';
import { createContext, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import { pageOrganization, useWorkspaces, workspaceAddress } from '~/modules/workspaces/workspaces';
import { isApiError, messageOf, orpc, workspaceOrgId } from '@erxes/core-contract/client';

export type SetupStatus = Awaited<ReturnType<typeof orpc.auth.setupStatus.call>>;

/** Whether the installation still needs its first organisation (asked only when signed out), and how people sign in. */
export const useSetupStatus = (enabled: boolean) =>
  useQuery(
    orpc.auth.setupStatus.queryOptions({
      input: enabled ? undefined : skipToken,
      staleTime: 60_000,
      retry: false,
    }),
  );

/** The signed-in member and organisation; a 401 means signed out (`isSignedOut`). */
export const useSessionQuery = () =>
  useQuery(orpc.auth.me.queryOptions({ staleTime: 60_000, retry: false }));

/** The plugins that sign members in to the organisation this page names. */
export const useSignInProviders = () =>
  useQuery(orpc.auth.signInProviders.queryOptions({ input: pageOrganization() }));

/**
 * The name of the workspace whose own members sign in on this page, with passwords of their own:
 * null when it leads to none, or people sign in to it as themselves alone.
 */
export const useWorkspaceName = (setup: SetupStatus | undefined) => {
  const asked = pageOrganization();
  const enabled = setup?.multiOrg === true && 'organizationId' in asked;

  const { data, isPending } = useQuery(
    orpc.auth.signInProviders.queryOptions({ input: asked, enabled, retry: false }),
  );

  // Elsewhere the sign-in page asks the same for itself, and stays the page it is.
  const name = enabled && data?.password ? data.organization : null;

  return { isPending: enabled && isPending, name };
};

export const isSignedOut = (error: unknown) => isApiError(error, 'UNAUTHORIZED');

/**
 * Starts the app with the session a sign-in (or setup, or invitation) returned. That session is
 * the home organisation's, so a page under `/o/<orgId>/` asks again as its own organisation. The
 * browser may have been in other workspaces already: which ones it is in now is asked again too.
 */
export const useSignedIn = () => {
  const client = useQueryClient();

  return (session: Session) => {
    void client.resetQueries({ queryKey: orpc.workspaces.list.queryKey() });

    if (workspaceOrgId && workspaceOrgId !== session.organization.id)
      void client.resetQueries({ queryKey: orpc.auth.me.queryKey(), exact: true });
    else client.setQueryData(orpc.auth.me.queryKey(), session);
  };
};

const SessionContext = createContext<Session | null>(null);

export const SessionProvider = ({
  session,
  children,
}: {
  session: Session;
  children: ReactNode;
}) => (
  <SessionContext.Provider value={session}>
    {/* Plugin pages read the same session through erxes-ui (`Can`, `useHostSession`). */}
    <HostSessionProvider session={session}>{children}</HostSessionProvider>
  </SessionContext.Provider>
);

/** Inside the signed-in app: the current member and organisation. */
export const useSession = (): Session => {
  const session = useContext(SessionContext);

  if (!session) {
    throw new Error('useSession() is only available inside the signed-in app');
  }

  return session;
};

/**
 * `can('contacts.delete')`: whether the signed-in member's role allows an
 * action (the API checks the same; this only shapes the UI).
 */
export const useCan = () => {
  const { permissions } = useSession();

  return (action: string) => permissions.includes(action);
};

/**
 * The UI clears only after the server has cleared the HttpOnly session
 * cookie: otherwise the cookie would still work while the page says
 * "signed out". Then a fresh page load drops every cache, the live stream and
 * loaded plugin UIs, and shows sign-in: that of the workspace, for a member who signed in to it
 * alone. A failure says the member is still signed in.
 */
const useSignOutHandlers = (after?: () => void) => {
  const { toast } = useToast();
  const { t } = useTranslation('organization');
  const state = useWorkspaces();
  const only = state?.scoped && !state.personal ? state.current : null;

  return {
    onSuccess: ({ workspaces }: { workspaces: string[] }) => {
      forgetPerson({ orgIds: workspaces, account: !only });

      if (after) after();
      else window.location.assign(only ? workspaceAddress(only.orgId) : paths.home);
    },
    onError: (error: Error) =>
      toast({
        variant: 'destructive',
        title: t('logout-failed'),
        description: `${messageOf(error)} ${t('logout-retry')}`,
      }),
  };
};

/** Signs out, then goes to sign-in, or does what `after` says. */
export const useSignOut = (after?: () => void) =>
  useMutation(orpc.auth.signOut.mutationOptions(useSignOutHandlers(after)));
