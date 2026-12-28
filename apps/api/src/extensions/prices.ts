import type { PluginPrice } from '@erxes/extension';
import { logger } from '~/logger';
import { planSource } from './extensions';

const KEEP_MS = 5 * 60_000;

interface Kept {
  prices: PluginPrice[];
  of: ReturnType<typeof planSource>;
  until: number;
}

let last: Kept | null = null;

/** What plugins cost at least. Cards show no price while the extension that knows doesn't answer. */
export const pluginPrices = async (): Promise<PluginPrice[]> => {
  const source = planSource();

  if (!source?.prices) return [];

  if (last?.of === source && last.until >= Date.now()) return last.prices;

  try {
    const prices = await source.prices();

    last = { prices, of: source, until: Date.now() + KEEP_MS };

    return prices;
  } catch (error) {
    logger.warn({ err: error }, 'plugin prices are not known now');

    return [];
  }
};
