import { unscoped } from '~/orpc';
import { extensionSlots } from './web';

export const extensionsRouter = {
  slots: unscoped.extensions.slots.handler(() => extensionSlots()),
};
