import { stored } from 'erxes-ui';
import { atom } from 'jotai';
import { z } from 'zod';

/** A question asked from elsewhere in the app, put in the personal chat's composer to send. */
export const personalAskState = atom<string | null>(null);

/** The conversation open in the floating panel; null is a new chat. */
export const personalPanelThreadState = stored({
  key: 'erxes:personal:panel-thread',
  schema: z.string().nullable(),
  initial: null,
});
