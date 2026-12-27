import type { DeletedWorkspace } from '@erxes/core-contract';
import { workspaceOrgId } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { forgetWorkspaceStorage } from 'erxes-ui';
import { type ReactNode, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { FullScreenSpinner, LoadPage } from '~/components/FullScreen';
import { usePersonUpdates } from '~/lib/live';
import { AuthShell } from '~/modules/auth/components/AuthParts';
import { AccountFooter } from '../WorkspaceChooser';
import { WorkspaceList } from '../WorkspaceList';
import type { Workspace } from '../workspaces';
import { DeletedWorkspaces, personQuery } from './DeletedWorkspaces';

/** The page of a workspace that was deleted: whoever worked in it goes on to another of theirs. */
const DeletedPage = ({
  workspace: { orgId, name },
  others,
}: {
  workspace: DeletedWorkspace;
  others: Workspace[];
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'delete' });

  useEffect(() => forgetWorkspaceStorage(orgId), [orgId]);

  return (
    <AuthShell title={t('was-deleted', { name })}>
      <DeletedWorkspaces only={orgId} />
      {others.length > 0 && <WorkspaceList organizations={others} />}
      <AccountFooter />
    </AuthShell>
  );
};

/**
 * This tab's workspace, which its person can't open: deleted, when it is one of theirs, and open
 * again by itself once it is restored; `children` for any other.
 */
export const UnlessDeleted = ({ children }: { children: ReactNode }) => {
  const person = useQuery({ ...personQuery, refetchOnMount: 'always' });
  const deleted = person.data?.deleted.find(({ orgId }) => orgId === workspaceOrgId);
  const others = person.data?.organizations ?? [];

  usePersonUpdates();

  if (deleted) return <DeletedPage workspace={deleted} others={others} />;

  // What is known from before may be from before it was deleted.
  if (person.isFetching) return <FullScreenSpinner />;

  if (others.some(({ orgId }) => orgId === workspaceOrgId))
    return <LoadPage href={window.location.href} />;

  return children;
};
