import { workspaceOrgId } from '@erxes/core-contract/client';
import { Spinner } from 'erxes-ui';
import { useSetAtom } from 'jotai';
import { type ReactNode, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { WorkspaceChooser } from './WorkspaceChooser';
import {
  lastWorkspaceState,
  useWorkspacesQuery,
  type Workspaces,
  WorkspacesContext,
  workspaceAddress,
} from './workspaces';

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
      {children}
    </WorkspacesContext>
  );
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

  return <WorkspaceChooser workspaces={workspaces} path={path} />;
};
