import { useQuery } from '@tanstack/react-query';
import { orpc } from '@erxes/core-contract/client';

/** The organisation's plan and standing (self-hosted: `saas: false`). Refreshed every 5 minutes. */
export const usePlan = () =>
  useQuery(orpc.saas.plan.queryOptions({ staleTime: 60_000, refetchInterval: 5 * 60_000 }));

/** Nobody may work in this workspace now: it was suspended, or its plan ended. */
export const useIsClosed = () => (usePlan().data?.organizationStatus ?? 'active') !== 'active';
