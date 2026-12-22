import { Avatar, cn } from 'erxes-ui';

/** Who the menu is for: the person's own name with linked organisations, else the member's. */
export interface Identity {
  /** The menu's heading. */
  name: string | null;
  /** The avatar's tooltip and initial. */
  label: string;
  email: string | null;
  avatarUrl?: string | null;
}

/** In the person's capsule, on the member's lone button, and at the head of the menu. */
const AVATAR_SIZES = {
  bar: 'size-5 text-3xs',
  member: 'size-6 text-xs',
  menu: 'size-9 text-sm',
} as const;

/**
 * A person, round: their picture, or their initial on a primary tint until it loads.
 * Organisations are square, so the two never read alike. Decorative: the button it sits on
 * is named, and in the menu their name is beside it.
 */
export const PersonAvatar = ({
  identity,
  size,
}: {
  identity: Identity;
  size: keyof typeof AVATAR_SIZES;
}) => (
  <span
    aria-hidden
    className={cn(
      'group/avatar relative flex shrink-0 overflow-hidden rounded-full',
      AVATAR_SIZES[size],
    )}
  >
    {identity.avatarUrl && <Avatar.Image src={identity.avatarUrl} />}
    <span className="flex size-full items-center justify-center bg-primary/15 font-semibold text-primary-text uppercase group-has-data-loaded/avatar:hidden">
      {identity.label.charAt(0)}
    </span>
  </span>
);
