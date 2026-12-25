import { orpc } from '@erxes/core-contract/client';
import { useQueryClient } from '@tanstack/react-query';
import { workspacesQuery } from '../workspaces';

/** Reads the person and their workspaces again, once one was added, left or declined. */
export const useRefreshWorkspaces = () => {
  const client = useQueryClient();

  return () => {
    void client.invalidateQueries({ queryKey: orpc.personal.key() });
    void client.invalidateQueries({ queryKey: workspacesQuery.queryKey });
  };
};
