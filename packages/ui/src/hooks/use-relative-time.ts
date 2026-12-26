import { useSyncExternalStore } from 'react';
import { type DateInput, useFormat } from '../lib/format';
import { eachMinute } from '../utils/each-minute';

/**
 * How long ago or ahead ("5 minutes ago"), counting on while on screen.
 * Null without a time. A component keeps what `useFormat().relative` said the first time.
 */
export const useRelativeTime = (value: DateInput | null | undefined) => {
  const { relative } = useFormat();

  return useSyncExternalStore(eachMinute, () =>
    value === null || value === undefined ? null : relative(value),
  );
};
