import { Avatar, cn, readImage } from 'erxes-ui';
import { workspaceInitials, workspaceTone } from './workspaces';

const SIZES = {
  // The top bar's: fits a 32px control with room round it.
  sm: 'size-5 rounded-sm text-3xs',
  lg: 'size-6 rounded-md text-sm',
  xl: 'size-8 rounded-md text-base',
  // The workspace rail's tile.
  rail: 'size-9 rounded-lg text-sm',
  // Settings › General, where it is changed.
  logo: 'size-16 rounded-xl text-xl',
} as const;

/**
 * An organisation's logo, or its initials tinted by its name, in a rounded square: beside its name in the
 * top bar, the selector and the chooser. People are round; organisations are square. CSS draws
 * the initials: as text, a button holding them would show a word its name lacks.
 */
export const WorkspaceBadge = ({
  name,
  logoUrl,
  size = 'lg',
}: {
  name: string;
  logoUrl?: string | null;
  size?: keyof typeof SIZES;
}) => (
  <span aria-hidden className={cn('flex shrink-0 overflow-hidden', SIZES[size])}>
    <Avatar corners="square" className="size-full">
      <Avatar.Image src={readImage(logoUrl)} className="object-contain" />
      <Avatar.Fallback>
        <span
          data-initials={workspaceInitials(name)}
          className={cn(
            'drawn-initials flex shrink-0 items-center justify-center font-semibold',
            SIZES[size],
            workspaceTone(name),
          )}
        />
      </Avatar.Fallback>
    </Avatar>
  </span>
);
