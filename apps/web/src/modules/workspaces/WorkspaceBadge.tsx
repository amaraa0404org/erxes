import { scopeCoreAddress } from '@erxes/core-contract/client';
import { Avatar, cn, readImage } from 'erxes-ui';
import { workspaceInitials, workspaceTone } from './workspaces';

const SIZES = {
  // The top bar's: fits a 32px control with room round it.
  sm: 'size-5 rounded-sm text-3xs',
  lg: 'size-6 rounded-md text-sm',
  xl: 'size-8 rounded-md text-base',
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
  orgId,
  size = 'lg',
}: {
  name: string;
  logoUrl?: string | null;
  /** The organisation, where it may be another than this page's: its logo is a file of its own. */
  orgId?: string;
  size?: keyof typeof SIZES;
}) => (
  <span aria-hidden className={cn('flex shrink-0 overflow-hidden', SIZES[size])}>
    <Avatar corners="square" className="size-full">
      <Avatar.Image
        src={readImage(logoUrl && orgId ? scopeCoreAddress(logoUrl, orgId) : logoUrl)}
        className="object-contain"
      />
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
