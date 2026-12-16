import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { useWorkspaces } from './workspaces';
import { workspaceTargetsOf, forgetUnlistedWorkspaces } from './crossWorkspace';

/**
 * The organisations the top bar reaches (see `workspaceTargetsOf`), and the cache kept to them:
 * answers from an organisation the list dropped are removed whenever the list changes.
 */
export const useWorkspaceTargets = () => {
  const state = useWorkspaces();
  const client = useQueryClient();

  useEffect(() => forgetUnlistedWorkspaces(client, state), [client, state]);

  return useMemo(() => workspaceTargetsOf(state), [state]);
};
