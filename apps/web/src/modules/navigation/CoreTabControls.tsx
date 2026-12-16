import { cn } from 'erxes-ui';
import type { ComponentProps } from 'react';
import { useCoreTabVertical } from './coreTabSide';
import { barControl, capsuleSegment } from './coreTabStyles';

/** How wide a capsule's half is across a bar: an icon, a chevron, or a badge with its name. */
const SEGMENT_WIDTHS = {
  icon: 'w-8',
  chevron: 'w-6 sm:w-7',
  label: 'min-w-8 px-1.5 sm:px-2',
} as const;

/**
 * A half of a `CoreTabCapsule`, as a plain button: a trigger renders it, so menus and popovers
 * open from it with their own props. In a rail each half is a 32px square.
 */
export const CapsuleSegment = ({
  width,
  className,
  ...props
}: ComponentProps<'button'> & { width: keyof typeof SEGMENT_WIDTHS }) => {
  const vertical = useCoreTabVertical();

  return (
    <button
      type="button"
      {...props}
      className={cn(capsuleSegment(vertical), !vertical && SEGMENT_WIDTHS[width], className)}
    />
  );
};

/**
 * The app launcher's button: a 32px square, or with `labelled` from `sm` up its icon and name,
 * so a bar with no tab open says where to start.
 */
export const LauncherButton = ({
  labelled,
  className,
  ...props
}: ComponentProps<'button'> & { labelled: boolean }) => (
  <button
    type="button"
    {...props}
    className={barControl(cn(labelled ? 'w-8 sm:w-auto sm:px-2.5' : 'w-8', className))}
  />
);
