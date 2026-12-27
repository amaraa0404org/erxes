import { paths } from '~/lib/paths';
import { useQuery } from '@tanstack/react-query';
import { orpc, workspaceOrgId } from '@erxes/core-contract/client';
import { endWithPerson, keepOnlyFor, lazyNamed, Spinner } from 'erxes-ui';
import { useAtomValue, useSetAtom } from 'jotai';
import { type ReactNode, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { SessionProvider, useSession } from '~/modules/auth/session';
import {
  lastWorkspaceState,
  useWorkspacesQuery,
  type Workspaces,
  WorkspacesContext,
  workspaceHref,
} from './workspaces';

const UnlessDeleted = lazyNamed(() => import('./delete/DeletedPage'), 'UnlessDeleted');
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

/**
 * The page of somebody another tab signed out: nothing of it shows any more, and it loads anew,
 * without what this tab still knows, as sign-in or as whoever is signed in now.
 */
const EndedPage = () => {
  useEffect(() => window.location.reload(), []);

  return <FullPageSpinner />;
};

/** The organisation this tab opened, offered first after the next sign-in. */
const RememberWorkspace = ({ orgId }: { orgId: string }) => {
  const setLast = useSetAtom(lastWorkspaceState);

  useEffect(() => setLast(orgId), [orgId, setLast]);

  return null;
};

/** The app, once what the browser kept for another account is gone. */
const OwnStorage = ({
  organizations,
  children,
}: {
  organizations?: Workspaces['organizations'];
  children: ReactNode;
}) => {
  const { user, organization } = useSession();

  // Before anything in the app reads what the browser keeps: an effect would run after that.
  const [members] = useState(() => {
    const all = organizations ?? [{ orgId: organization.id, userId: user.id }];

    keepOnlyFor(all);

    // This page is over once its own workspace is, whoever works in the others.
    return workspaceOrgId ? all.filter(({ orgId }) => orgId === workspaceOrgId) : all;
  });

  const [ended, setEnded] = useState(false);

  useEffect(() => endWithPerson(members, () => setEnded(true)), [members]);

  return ended ? <EndedPage /> : children;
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
  if (!current)
    return (
      <UnlessDeleted>
        <WorkspaceChooser organizations={workspaces.organizations} notice={t('not-yours')} />
      </UnlessDeleted>
    );

  return (
    <WorkspacesContext value={{ ...workspaces, current }}>
      <RememberWorkspace orgId={orgId} />
      {workspaces.personal ? <PersonalDefaults>{children}</PersonalDefaults> : children}
    </WorkspacesContext>
  );
};

/**
 * A page outside every workspace: a link to one app page asks which workspace it is for;
 * signing in goes where the person chose to land, the workspace used last unless they did.
 */
const Landing = ({ workspaces, path }: { workspaces: Workspaces; path: string }) => {
  const location = useLocation();
  const last = useAtomValue(lastWorkspaceState);
  const atRoot = location.pathname === paths.home && !location.search && !location.hash;

  const profile = useQuery(
    orpc.personal.get.queryOptions({ enabled: atRoot, retry: false, staleTime: 60000 }),
  );

  if (atRoot && profile.isPending) return <FullPageSpinner />;

  if (atRoot && profile.data) {
    const { landing } = profile.data.appearance;
    const lastUsed = workspaces.organizations.find(({ orgId }) => orgId === last);

    if (landing === 'profile') return <LoadPage href={paths.personal.root} />;

    if (landing === 'last' && lastUsed) return <LoadPage href={workspaceHref(lastUsed, path)} />;
  }

  return <WorkspaceChooser organizations={workspaces.organizations} path={path} />;
};

/** The person's own settings, which each workspace's settings lead to. */
const PERSONAL_PAGES = new Map<string, string>([
  [paths.settings.profile, paths.personal.root],
  [paths.settings.security, paths.personal.security],
  [paths.settings.notifications, paths.personal.preferences],
  [paths.settings.appearance, paths.personal.preferences],
  [paths.settings.assistantLook, paths.personal.assistant],
  [paths.settings.assistantMemory, paths.personal.notes],
  [paths.settings.assistantSkills, paths.personal.notes],
]);

const personalPageOf = ({ pathname, search }: { pathname: string; search: string }) =>
  pathname === paths.assistant && !search ? paths.personal.assistant : PERSONAL_PAGES.get(pathname);

/**
 * Puts the signed-in app in an organisation. Where one address serves several (`scoped`), each has
 * its pages under `/o/<orgId>/`: an unscoped address opens the only one the browser is signed in
 * to, or asks which, keeping the page it named. Elsewhere a member's session has one organisation
 * and runs unscoped, and a scoped address loads its unscoped page.
 */
export const WorkspaceGate = ({ children: app }: { children: ReactNode }) => {
  const query = useWorkspacesQuery();
  const location = useLocation();
  const path = `${location.pathname}${location.search}${location.hash}`;

  if (query.isPending) return <FullPageSpinner />;

  const children = <OwnStorage organizations={query.data?.organizations}>{app}</OwnStorage>;

  // Core can't list organisations: the session's own works as before, unscoped or scoped.
  if (query.isError) return children;

  const workspaces = query.data;

  if (!workspaces.scoped) {
    if (workspaceOrgId) return <LoadPage href={path} />;

    const home = workspaces.organizations.find(({ orgId }) => orgId === workspaces.homeOrgId);

    return (
      <WorkspacesContext value={{ ...workspaces, current: home ?? null }}>
        {children}
      </WorkspacesContext>
    );
  }

  const personalPage = workspaces.personal && personalPageOf(location);

  if (personalPage) return <LoadPage href={personalPage} />;

  if (workspaceOrgId) {
    return (
      <Scoped workspaces={workspaces} orgId={workspaceOrgId}>
        {children}
      </Scoped>
    );
  }

  const [only, another] = workspaces.organizations;

  if (only && !another) return <LoadPage href={workspaceHref(only, path)} />;

  return <Landing workspaces={workspaces} path={path} />;
};
