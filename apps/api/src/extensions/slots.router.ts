import { unscoped } from '~/orpc';
import { pluginPrices } from './prices';
import { extensionSlots } from './web';

export const extensionsRouter = {
  slots: unscoped.extensions.slots.handler(() => extensionSlots()),
  prices: unscoped.extensions.prices.handler(async () => ({ data: await pluginPrices() })),
};
