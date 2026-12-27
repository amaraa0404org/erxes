import { messageOf, orpc } from '@erxes/core-contract/client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { forgetWorkspaceStorage, useConfirm, useToast } from 'erxes-ui';
import { useSetAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { lastOwnerState } from './delete/lastOwner';
import type { Workspace } from './workspaces';

/**
 * Asks, then ends the person's membership in a workspace; `onLeft` once it is over. Its only owner
 * gets the two ways there are instead (`LastOwner`).
 */
export const useLeaveWorkspace = (onLeft: () => void) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const { confirm } = useConfirm();
  const { toast } = useToast();
  const client = useQueryClient();
  const setLastOwner = useSetAtom(lastOwnerState);
  const fail = (error: Error) => toast({ variant: 'destructive', title: messageOf(error) });

  const leave = useMutation(
    orpc.personal.leave.mutationOptions({
      onSuccess: (_, { organizationId }) => {
        forgetWorkspaceStorage(organizationId);
        onLeft();
      },
      onError: fail,
    }),
  );

  const confirmed = ({ orgId, name }: Workspace) =>
    void confirm({
      message: t('leave-title', { name }),
      options: { description: t('leave-help'), okLabel: t('leave') },
    }).then(() => leave.mutate({ organizationId: orgId }));

  const ask = async (workspace: Workspace) => {
    const { orgId, name, logoUrl, owner, signIn } = workspace;

    // One that wants its own sign-in first tells nothing of itself: leaving it says if they can't.
    if (owner && !signIn) {
      const [{ onlyOwner, open, alone }, { canCreate: canDelete }] = await Promise.all([
        client.query(
          orpc.personal.deletion.queryOptions({ input: { organizationId: orgId }, staleTime: 0 }),
        ),
        client.query(orpc.personal.get.queryOptions({ staleTime: 60_000 })),
      ]);

      const canMakeOwner = open && !alone;

      if (onlyOwner && (canMakeOwner || canDelete)) {
        setLastOwner({ orgId, name, logoUrl, canMakeOwner, canDelete });

        return;
      }
    }

    confirmed(workspace);
  };

  return {
    leaving: leave.isPending,
    ask: (workspace: Workspace) => void ask(workspace).catch(fail),
  };
};
