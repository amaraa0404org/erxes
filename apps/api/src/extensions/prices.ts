import type { PluginPrice } from '@erxes/extension';
import { logger } from '~/logger';
import { planSource } from './extensions';

const KEEP_MS = 5 * 60_000;

let kept: {
  prices: Promise<PluginPrice[]>;
  of: ReturnType<typeof planSource>;
  until: number;
} | null = null;

/** What plugins cost at least. Cards show no price while the extension that knows doesn't answer. */
export const pluginPrices = async (): Promise<PluginPrice[]> => {
  const source = planSource();

  if (!source?.prices) return [];

  if (!kept || kept.of !== source || kept.until < Date.now()) {
    kept = { prices: source.prices(), of: source, until: Date.now() + KEEP_MS };
  }

  return kept.prices.catch((error: unknown) => {
    kept = null;
    logger.warn({ err: error }, 'plugin prices are not known now');

    return [];
  });
};
