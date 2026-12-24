import { orpc } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { useCan } from '~/modules/auth/session';

/** Whether erxes support can visit workspaces on this server; false for all but the owners. */
export const useSupportAvailable = () => {
  const enabled = useCan()('support.manage');

  const { data } = useQuery(
    orpc.supportAccess.settings.queryOptions({ enabled, staleTime: Infinity }),
  );

  return data?.available === true;
};
