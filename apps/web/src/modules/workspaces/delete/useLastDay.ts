import type { DeletedWorkspace } from '@erxes/core-contract';
import { todayIn, useFormat } from 'erxes-ui';

export type Owned = NonNullable<DeletedWorkspace['owned']>;

const DAY_MS = 24 * 3600 * 1000;

/** How long a deleted workspace can be restored. */
export const RESTORE_DAYS = 30;

/** An instant as its day in the workspace's own time zone, in the person's language. */
export const useDayThere = () => {
  const format = useFormat();

  return (at: string, timezone: string) => format.date(todayIn(timezone, new Date(at)));
};

/** Whole days until `at`, the one that has begun counted. */
export const daysUntil = (at: string) =>
  Math.max(0, Math.ceil((Date.parse(at) - Date.now()) / DAY_MS));
