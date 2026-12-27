import type { DeletedWorkspace } from '@erxes/core-contract';
import { todayIn, useFormat } from 'erxes-ui';

export type Owned = NonNullable<DeletedWorkspace['owned']>;

const DAY_MS = 24 * 3600 * 1000;

/** An instant as its day in the workspace's own time zone, in the person's language. */
export const useDayThere = () => {
  const format = useFormat();

  return (at: string, timezone: string) => format.date(todayIn(timezone, new Date(at)));
};

/** From today to the day `at` is in: 0 on that day itself. */
export const daysUntil = (at: string) =>
  Math.max(0, Math.floor((Date.parse(at) - Date.now()) / DAY_MS));

/** How much of its time to be restored is left, in percent. */
export const shareLeft = ({ deletedAt, purgeAt }: Pick<Owned, 'deletedAt' | 'purgeAt'>) => {
  const whole = Date.parse(purgeAt) - Date.parse(deletedAt);
  const left = Date.parse(purgeAt) - Date.now();

  return Math.max(0, Math.min(100, Math.ceil((left / whole) * 100)));
};
