import type { DeletedWorkspace } from '@erxes/core-contract';
import { todayIn, useFormat } from 'erxes-ui';

export type Owned = NonNullable<DeletedWorkspace['owned']>;

const DAY_MS = 24 * 3600 * 1000;

/** How long a deleted workspace can be restored: until the end of the day these are over. */
const RESTORE_DAYS = 30;

/** An instant as its day in the workspace's own time zone, in the person's language. */
export const useDayThere = () => {
  const format = useFormat();

  return (at: string, timezone: string) => format.date(todayIn(timezone, new Date(at)));
};

/** From today to the day `at` is in: 0 on that day itself. */
export const daysUntil = (at: string) =>
  Math.max(0, Math.floor((Date.parse(at) - Date.now()) / DAY_MS));

/** How much of the time to restore it is left, in percent. */
export const shareLeft = (purgeAt: string) =>
  Math.min(100, Math.ceil(((Date.parse(purgeAt) - Date.now()) / DAY_MS / RESTORE_DAYS) * 100));
