import { messageOf, orpc } from '@erxes/core-contract/client';
import { useMutation } from '@tanstack/react-query';
import { forgetWorkspaceStorage, useConfirm, useToast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { Workspace } from './workspaces';

/** Asks, then ends the person's membership in a workspace; `onLeft` once it is over. */
export const useLeaveWorkspace = (onLeft: () => void) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const { confirm } = useConfirm();
  const { toast } = useToast();

  const leave = useMutation(
    orpc.personal.leave.mutationOptions({
      onSuccess: (_, { organizationId }) => {
        forgetWorkspaceStorage(organizationId);
        onLeft();
      },
      onError: (error) => toast({ variant: 'destructive', title: messageOf(error) }),
    }),
  );

  return {
    leaving: leave.isPending,
    ask: ({ orgId, name }: Pick<Workspace, 'orgId' | 'name'>) =>
      void confirm({
        message: t('leave-title', { name }),
        options: { description: t('leave-help'), okLabel: t('leave') },
      }).then(() => leave.mutate({ organizationId: orgId })),
  };
};
