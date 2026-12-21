/** Value lists for personal accounts, their security log, avatars and assistant notes. */

/** How a member proved control when it was linked to another organisation's member. */
export const ACCOUNT_LINK_PROOFS = ['password', 'password_code'] as const;

/**
 * How a member reaches a personal account: `own`, the account made for it, or `joined`, another
 * linked member's account it was explicitly given. A member has at most one of each.
 */
export const ACCOUNT_MEMBER_KINDS = ['own', 'joined'] as const;

/** What a personal account's own log records. */
export const ACCOUNT_EVENT_ACTIONS = [
  'account.created',
  'account.updated',
  'account.shared',
  'account.unshared',
  'account.detached',
  'account.signed_in',
  'account.sign_in_failed',
  'account.password_changed',
  'account.two_factor_enabled',
  'account.two_factor_disabled',
  'account.sessions_ended',
] as const;

export const PERSONAL_NOTE_KINDS = ['memory', 'skill'] as const;
export const PERSONAL_MESSAGE_ROLES = ['user', 'assistant'] as const;

/** Image MIME types accepted for uploaded personal avatars. */
export const AVATAR_CONTENT_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;
