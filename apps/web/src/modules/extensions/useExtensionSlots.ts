import { orpc } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';

export type ExtensionSlots = Awaited<ReturnType<typeof orpc.extensions.slots.call>>;

/** The pages this server's extensions draw, and what they add to them. */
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

/** What draws the workspace's credits in the top bar and beside AI, if an extension does. */
export const useCreditsSlot = () => useExtensionSlots().data?.credits ?? null;

/** The extension that takes owners' messages about a closed workspace, if one does. */
export const useHostContactExtension = () => useExtensionSlots().data?.contactHost ?? null;
