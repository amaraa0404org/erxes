import { orpc } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';

/** What this server's extensions add to the Marketplace, and its Billing page. */
export const useExtensionSlots = () =>
  useQuery(orpc.extensions.slots.queryOptions({ staleTime: Infinity }));

/** What each plugin costs a month at least, by its name, where an extension sells them. */
export const usePluginPrices = (sells: boolean) =>
  useQuery(
    orpc.extensions.prices.queryOptions({
      enabled: sells,
      select: ({ data }) => new Map(data.map((price) => [price.code, price])),
    }),
  );

/** Whether an extension bills this server's workspaces: they have a Billing page. */
export const useBillingEnabled = () => Boolean(useExtensionSlots().data?.billing);
