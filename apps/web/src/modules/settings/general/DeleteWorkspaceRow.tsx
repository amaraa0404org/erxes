import { orpc } from '@erxes/core-contract/client';
import { IconTrash } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, lazyNamed, LoadingBoundary } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useDeleteLink } from '~/modules/workspaces/delete/deleteLink';
import { useWorkspaces } from '~/modules/workspaces/workspaces';

const DeleteWorkspace = lazyNamed(
  () => import('~/modules/workspaces/delete/DeleteWorkspace'),
  'DeleteWorkspace',
);

/** Its owners delete the workspace here, where people make workspaces themselves. */
export const DeleteWorkspaceRow = () => {
  const { t } = useTranslation('workspace', { keyPrefix: 'delete' });
  const workspaces = useWorkspaces();
  const current = workspaces?.personal ? workspaces.current : null;

  const person = useQuery(
    orpc.personal.get.queryOptions({
      enabled: current?.owner === true,
      retry: false,
      staleTime: 60_000,
    }),
  );

  const [{ delete: asked }, setLink] = useDeleteLink();

  if (!current?.owner || !person.data?.canCreate) return null;

  return (
    <section className="flex items-center gap-3 rounded-lg border px-4 py-3">
      <IconTrash aria-hidden className="size-5 shrink-0 text-muted-foreground" />
      <h2 className="min-w-0 flex-1 text-sm font-medium">{t('delete')}</h2>
      <Button
        variant="outline"
        tone="destructive"
        aria-label={t('title', { name: current.name })}
        onClick={() => void setLink({ delete: current.orgId })}
      >
        {t('delete-one')}
      </Button>
      <LoadingBoundary fallback={null}>{asked && <DeleteWorkspace />}</LoadingBoundary>
    </section>
  );
};
