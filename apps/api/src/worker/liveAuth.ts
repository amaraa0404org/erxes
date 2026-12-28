import { withoutValues } from '@erxes/plugin-sdk/logger';
import type { Guest } from '~/modules/live/guests';
import { recheck } from '~/modules/live/recheck';
import { prepareCore } from './bindCore';
import { requestRunner } from './requests';
import { requestDb } from './tunnel';

const run = requestRunner({ database: () => requestDb('erxes-live'), prepare: prepareCore });

/** `recheck` for a room of `erxes-live` (`LiveAuth`, `./index.ts`), with connections of its own. */
export const recheckGuests = async (guests: Guest[]) => {
  try {
    return await run(() => recheck(guests));
  } catch (error) {
    // The room logs what it throws.
    throw withoutValues(error);
  }
};
