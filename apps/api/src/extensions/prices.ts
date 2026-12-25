import { perHost } from '@erxes/core-db';
import type { PluginPrice } from '@erxes/extension';
import { logger } from '~/logger';
import { planSource } from './extensions';

const KEEP_MS = 5 * 60_000;

interface Kept {
  prices: Promise<PluginPrice[]>;
  of: ReturnType<typeof planSource>;
  until: number;
}

const lastPrices = perHost((): Kept | null => null);

/** What plugins cost at least. Cards show no price while the extension that knows doesn't answer. */
export const pluginPrices = async (): Promise<PluginPrice[]> => {
  const source = planSource();

  if (!source?.prices) return [];

  const last = lastPrices.get();

  const kept =
    last && last.of === source && last.until >= Date.now()
      ? last
      : lastPrices.set({ prices: source.prices(), of: source, until: Date.now() + KEEP_MS });

  return kept.prices.catch((error: unknown) => {
    lastPrices.clear();
    logger.warn({ err: error }, 'plugin prices are not known now');

    return [];
  });
};
