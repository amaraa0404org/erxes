import { cn } from 'erxes-ui';
import { workspaceInitials, workspaceTone } from './workspaces';

const SIZES = {
  // The top bar's: fits a 32px control with room round it.
  sm: 'size-5 rounded-sm text-3xs',
  lg: 'size-6 rounded-md text-sm',
  xl: 'size-8 rounded-md text-base',
  // The workspace rail's tile.
  rail: 'size-9 rounded-lg text-sm',
} as const;

/**
 * An organisation's initials in a rounded square, tinted by its name: beside its name in the
 * top bar, the selector and the chooser. People are round; organisations are square. CSS draws
 * the initials: as text, a button holding them would show a word its name lacks.
 */
export const WorkspaceBadge = ({
  name,
  size = 'lg',
}: {
  name: string;
  size?: keyof typeof SIZES;
}) => (
  <span
    aria-hidden
    data-initials={workspaceInitials(name)}
    className={cn(
      'drawn-initials flex shrink-0 items-center justify-center font-semibold uppercase',
      SIZES[size],
      workspaceTone(name),
    )}
  />
);
