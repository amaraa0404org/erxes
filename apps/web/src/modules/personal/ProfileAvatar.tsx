import { Avatar, cn } from 'erxes-ui';

const SIZES = {
  sm: 'size-8 text-xs',
  md: 'size-9 text-sm',
  lg: 'size-12 text-base',
  xl: 'size-24 text-3xl',
} as const;

/** One or two uppercase initials for a person: first and last word when named, else their email's first character. */
export const personInitials = (fullName: string | null | undefined, email: string): string => {
  const cleaned = (fullName ?? '').trim();

  if (cleaned) {
    const parts = cleaned.split(/\s+/).filter(Boolean);

    if (parts.length >= 2) {
      const first = parts[0]?.charAt(0) ?? '';
      const last = parts.at(-1)?.charAt(0) ?? '';

      return `${first}${last}`.toUpperCase();
    }

    return cleaned.charAt(0).toUpperCase();
  }

  return (email.trim().charAt(0) || '?').toUpperCase();
};

/**
 * A person's circular avatar: their uploaded photo when set and loaded, else initials on a
 * primary tint matching the top bar's person capsule. People are round; workspaces are square.
 */
export const ProfileAvatar = ({
  fullName,
  email,
  avatarUrl,
  size = 'md',
  className,
}: {
  fullName: string | null | undefined;
  email: string;
  avatarUrl?: string | null;
  size?: keyof typeof SIZES;
  className?: string;
}) => (
  <span
    aria-hidden
    className={cn(
      'group/avatar relative flex shrink-0 items-center justify-center overflow-hidden rounded-full ring-1 ring-primary/20 select-none',
      SIZES[size],
      className,
    )}
  >
    {avatarUrl && <Avatar.Image src={avatarUrl} />}
    <span className="flex size-full items-center justify-center bg-primary/15 font-semibold tracking-tight text-primary-text uppercase group-has-data-loaded/avatar:hidden">
      {personInitials(fullName, email)}
    </span>
  </span>
);
