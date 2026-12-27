import { useQuery } from '@tanstack/react-query';
import { orpc } from '@erxes/core-contract/client';

const EVERY_MS = 5 * 60_000;

/** Closed, no live update tells that it is open again. */
const CLOSED_EVERY_MS = 30_000;

/** The organisation's plan and standing (self-hosted: `saas: false`), read again now and then. */
export const usePlan = () =>
  useQuery(
    orpc.saas.plan.queryOptions({
      staleTime: 60_000,
      refetchInterval: ({ state }) =>
        (state.data?.organizationStatus ?? 'active') === 'active' ? EVERY_MS : CLOSED_EVERY_MS,
    }),
  );

/** Nobody may work in this workspace now: it was suspended, or its plan ended. */
export const useIsClosed = () => (usePlan().data?.organizationStatus ?? 'active') !== 'active';
