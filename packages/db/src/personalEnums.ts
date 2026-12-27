/** Value lists for personal accounts, their security log, avatars and assistant notes. */

export const ACCOUNT_EVENT_ACTIONS = [
  'account.created',
  'account.updated',
  'account.signed_in',
  'account.sign_in_failed',
  'account.password_changed',
  'account.method_connected',
  'account.method_removed',
  'account.passkey_added',
  'account.passkey_removed',
  'account.two_factor_enabled',
  'account.two_factor_disabled',
  'account.sessions_ended',
  'account.workspace_deleted',
  'account.workspace_restored',
] as const;

/** How a browser reaches the device that holds a passkey, as WebAuthn names it. */
export const PASSKEY_TRANSPORTS = [
  'ble',
  'cable',
  'hybrid',
  'internal',
  'nfc',
  'smart-card',
  'usb',
] as const;

/** WebAuthn's words for how much a site wants something of the device. */
export const PASSKEY_WISHES = ['required', 'preferred', 'discouraged'] as const;

/** What a device may say about its own make. */
export const PASSKEY_ATTESTATIONS = ['none', 'indirect', 'direct', 'enterprise'] as const;

/** Whether a passkey is in the device the browser runs on, or in one beside it. */
export const PASSKEY_ATTACHMENTS = ['platform', 'cross-platform'] as const;

/** How a sign-in method signs in: on its own page, or with a login typed here. */
export const SIGN_IN_METHOD_KINDS = ['redirect', 'password'] as const;

export const PERSONAL_NOTE_KINDS = ['memory', 'skill'] as const;
export const PERSONAL_MESSAGE_ROLES = ['user', 'assistant'] as const;

/** Image MIME types accepted for uploaded personal avatars. */
export const AVATAR_CONTENT_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;
