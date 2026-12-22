import { lazyNamed } from '~/lib/lazyNamed';
import { paths } from '~/lib/paths';
import { useQuery } from '@tanstack/react-query';
import { orpc, workspaceOrgId } from '@erxes/core-contract/client';
import { Spinner } from 'erxes-ui';
import { useAtomValue, useSetAtom } from 'jotai';
import { type ReactNode, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { SessionProvider, useSession } from '~/modules/auth/session';
import {
  lastWorkspaceState,
  useWorkspacesQuery,
  type Workspaces,
  WorkspacesContext,
  workspaceAddress,
} from './workspaces';

const WorkspaceChooser = lazyNamed(() => import('./WorkspaceChooser'), 'WorkspaceChooser');

const FullPageSpinner = () => (
  <div className="flex h-svh items-center justify-center">
    <Spinner />
  </div>
);

/** Loads `href` in place of this page: another organisation's app starts from a clean page. */
const LoadPage = ({ href }: { href: string }) => {
  useEffect(() => window.location.replace(href), [href]);

  return <FullPageSpinner />;
};

/** The organisation this tab opened, offered first after the next sign-in. */
const RememberWorkspace = ({ orgId }: { orgId: string }) => {
  const setLast = useSetAtom(lastWorkspaceState);

  useEffect(() => setLast(orgId), [orgId, setLast]);

  return null;
};

const PersonalDefaults = ({ children }: { children: ReactNode }) => {
  const session = useSession();
  const { i18n } = useTranslation();
  const profile = useQuery(orpc.personal.get.queryOptions({ retry: false, staleTime: 60000 }));
  const language = profile.data?.language;

  useEffect(() => {
    if (language && language !== i18n.language) void i18n.changeLanguage(language);
  }, [language, i18n]);

  const merged =
    !profile.isError && profile.data
      ? {
          ...session,
          appearance: {
            ...profile.data.appearance,
            startPage: profile.data.appearance.startPage ?? session.appearance.startPage,
          },
        }
      : session;

  return <SessionProvider session={merged}>{children}</SessionProvider>;
};

const Scoped = ({
  workspaces,
  orgId,
  children,
}: {
  workspaces: Workspaces;
  orgId: string;
  children: ReactNode;
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const current = workspaces.organizations.find((workspace) => workspace.orgId === orgId);

  // An address of an organisation this session doesn't work in names nothing about it.
  if (!current) {
    return (
      <WorkspaceChooser
        workspaces={workspaces}
        notice={t('not-yours', 'You can’t open that workspace. Choose one of yours.')}
      />
    );
  }

  return (
    <WorkspacesContext value={{ ...workspaces, current }}>
      <RememberWorkspace orgId={orgId} />
      <PersonalDefaults>{children}</PersonalDefaults>
    </WorkspacesContext>
  );
};

const MultiOrgLanding = ({ workspaces, path }: { workspaces: Workspaces; path: string }) => {
  const location = useLocation();
  const last = useAtomValue(lastWorkspaceState);
  const atRoot = location.pathname === paths.home && !location.search && !location.hash;

  const profile = useQuery(
    orpc.personal.get.queryOptions({ enabled: atRoot, retry: false, staleTime: 60000 }),
  );

  if (atRoot && profile.isPending) return <FullPageSpinner />;

  if (atRoot && profile.data) {
    const { landing } = profile.data.appearance;

    if (landing === 'profile') return <LoadPage href={paths.personal.root} />;

    if (landing === 'last' && last && workspaces.organizations.some((org) => org.orgId === last)) {
      return <LoadPage href={workspaceAddress(last, path)} />;
    }
  }

  return <WorkspaceChooser workspaces={workspaces} path={path} />;
};

/**
 * Puts the signed-in app in an organisation. With linked organisations (`enabled`) every page
 * lives under `/o/<orgId>/`: an unscoped address opens the only organisation, or asks which one,
 * keeping the page it named. Without, the app runs unscoped as it always has, and a scoped
 * address loads its unscoped page.
 */
export const WorkspaceGate = ({ children }: { children: ReactNode }) => {
  const query = useWorkspacesQuery();
  const location = useLocation();
  const path = `${location.pathname}${location.search}${location.hash}`;

  if (query.isPending) return <FullPageSpinner />;

  // Core can't list organisations: the session's own works as before, unscoped or scoped.
  if (query.isError) return children;

  const workspaces = query.data;

  if (!workspaces.enabled) {
    if (workspaceOrgId) return <LoadPage href={path} />;

    const home = workspaces.organizations.find(({ orgId }) => orgId === workspaces.homeOrgId);

    return (
      <WorkspacesContext value={{ ...workspaces, current: home ?? null }}>
        {children}
      </WorkspacesContext>
    );
  }

  const personal = new Map<string, string>([
    [paths.settings.profile, paths.personal.root],
    [paths.settings.security, paths.personal.security],
    [paths.settings.notifications, paths.personal.preferences],
    [paths.settings.appearance, paths.personal.preferences],
    [paths.settings.assistantLook, paths.personal.assistant],
    [paths.settings.assistantMemory, paths.personal.notes],
  ]);

  if (!location.search) personal.set(paths.assistant, paths.personal.assistant);
  const destination = personal.get(location.pathname);

  if (destination) return <LoadPage href={destination} />;

  if (workspaceOrgId) {
    return (
      <Scoped workspaces={workspaces} orgId={workspaceOrgId}>
        {children}
      </Scoped>
    );
  }

  if (workspaces.organizations.length <= 1) {
    return <LoadPage href={workspaceAddress(workspaces.homeOrgId, path)} />;
  }

  return <MultiOrgLanding workspaces={workspaces} path={path} />;
};
