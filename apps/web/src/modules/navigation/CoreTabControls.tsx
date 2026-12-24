import type { ComponentProps } from 'react';
import { cn } from 'erxes-ui';
import { barControl } from './coreTabStyles';

/**
 * A plain button of the bar, 32px high: menus and sheets open from it with their own props.
 * `named` holds words beside its picture; without, it is a square.
 */
export const BarButton = ({
  named = false,
  className,
  ...props
}: ComponentProps<'button'> & { named?: boolean }) => (
  <button
    type="button"
    {...props}
    className={barControl(cn(named ? 'px-1.5 sm:px-2' : 'w-8', className))}
  />
);

/**
 * The app launcher's button: a 32px square, or with `labelled` from `sm` up its icon and name,
 * so a bar with no tab open says where to start.
 */
export const LauncherButton = ({
  labelled,
  className,
  ...props
}: ComponentProps<'button'> & { labelled: boolean }) => (
  <BarButton {...props} className={cn(labelled ? 'w-8 sm:w-auto sm:px-2.5' : 'w-8', className)} />
);
