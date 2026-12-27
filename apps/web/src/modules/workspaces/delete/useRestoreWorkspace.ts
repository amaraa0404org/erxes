import { isApiError, messageOf, orpc } from '@erxes/core-contract/client';
import { useMutation } from '@tanstack/react-query';
import { useToast } from 'erxes-ui';
import { useRefreshWorkspaces } from '../add/useRefreshWorkspaces';

/** Brings a deleted workspace back; `onFull` when all the places they have are taken. */
export const useRestoreWorkspace = ({
  onRestored,
  onFull,
}: {
  onRestored?: () => void;
  onFull: () => void;
}) => {
  const { toast } = useToast();
  const refresh = useRefreshWorkspaces();

  return useMutation(
    orpc.personal.restoreWorkspace.mutationOptions({
      onSuccess: () => {
        refresh();
        onRestored?.();
      },
      onError: (error) => {
        refresh();

        if (isApiError(error, 'LIMIT_EXCEEDED')) onFull();
        else toast({ variant: 'destructive', title: messageOf(error) });
      },
    }),
  );
};
