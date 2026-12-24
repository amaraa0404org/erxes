import { orpc } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';

/** What this server's extensions add to the Marketplace, and its Billing page. */
export const useExtensionSlots = () =>
  useQuery(orpc.extensions.slots.queryOptions({ staleTime: Infinity }));

/** Whether an extension bills this server's workspaces: they have a Billing page. */
export const useBillingEnabled = () => Boolean(useExtensionSlots().data?.billing);
