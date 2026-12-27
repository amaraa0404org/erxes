import { ACCOUNT_EVENT_ACTIONS } from '@erxes/core-db/enums';
import { z } from 'zod';
import { base } from './authBase';
import { Id, isoDate } from './common';
import { ERRORS } from './errors';
import { Passkey } from './personalPasskeys';
import { NewPassword } from './values';

const route = base.errors({ CONFIRM_FIRST: ERRORS.CONFIRM_FIRST });

const ok = z.object({ ok: z.literal(true) });

/** What somebody signed in types to prove it is still them: `code` is one emailed to their own address. */
export const TYPED_WAYS = ['app', 'recovery', 'password', 'code'] as const;

const TypedWay = z.enum(TYPED_WAYS);

export type TypedWay = z.infer<typeof TypedWay>;

/** Every way to prove it, the quickest first: `passkey` is `personal.confirmWithPasskey`. */
export const CONFIRM_WAYS = ['passkey', ...TYPED_WAYS] as const;

export const ConfirmWay = z.enum(CONFIRM_WAYS);

export type ConfirmWay = z.infer<typeof ConfirmWay>;

/** How an account is protected, and what its owner has to confirm with. */
export const AccountSecurity = z.object({
  email: z.string().nullable(),
  password: z.object({
    set: z.boolean(),
    /** When it was last changed, if that is known. */
    changedAt: isoDate().nullable(),
  }),
  twoFactor: z.object({
    on: z.boolean(),
    /** Unused recovery codes; null while it is off. */
    recoveryCodes: z.int().nullable(),
  }),
  /** The passkeys that sign in to the account, the first one first. */
  passkeys: z.array(Passkey),
  /** Google and the other services this server signs in with; `email` is the one connected. */
  methods: z.array(z.object({ id: z.string(), label: z.string(), email: z.string().nullable() })),
  confirm: z.object({
    /** This browser may change the above now, without `confirm`. */
    done: z.boolean(),
    /** None: only signing in again proves it. */
    ways: z.array(ConfirmWay),
  }),
});

export type AccountSecurity = z.infer<typeof AccountSecurity>;

export const AccountActivity = z.object({
  id: Id,
  action: z.enum(ACCOUNT_EVENT_ACTIONS),
  ip: z.string().nullable(),
  userAgent: z.string().nullable(),
  method: z.string().nullable(),
  fields: z.array(z.string()).optional(),
  /** The workspace they deleted or restored, by its name then. */
  workspace: z.string().nullable().optional(),
  createdAt: isoDate(),
});

export type AccountActivity = z.infer<typeof AccountActivity>;

const NEEDS = '403 CONFIRM_FIRST when this browser has not confirmed in the last 10 minutes';

type Group = 'auth' | 'personal';

const protectionFor = (group: Group) => ({
  security: route
    .route({
      method: 'GET',
      path: `/${group}/security`,
      summary: 'Get how my account is protected',
      description:
        'The password, passkeys, two-factor sign-in and connected services of the signed-in account, and how it confirms a change to them',
    })
    .output(AccountSecurity),
  confirm: route
    .route({
      method: 'POST',
      path: `/${group}/confirm`,
      summary: 'Confirm it is me',
      description:
        'Lets this browser change how the account is protected for 10 minutes, for one of the `ways` of `security`. 400 WRONG_PASSWORD or WRONG_CODE; 429 after 10 tries in 15 minutes',
    })
    .input(z.object({ way: TypedWay, value: z.string().trim().min(1).max(200) }))
    .output(ok),
  changePassword: route
    .route({
      method: 'POST',
      path: `/${group}/password`,
      summary: 'Change my password',
      description: `Sets a first password or replaces it, and ends every other session. 400 SAME_PASSWORD when unchanged; ${NEEDS}`,
    })
    .input(z.object({ newPassword: NewPassword }))
    .output(ok),
  signOutOthers: route
    .route({
      method: 'POST',
      path: `/${group}/sign-out-others`,
      summary: 'Sign out everywhere else',
      description: `Ends every session of the account but this browser's. ${NEEDS}`,
    })
    .output(ok),
  activity: route
    .route({
      method: 'GET',
      path: `/${group}/activity`,
      summary: 'List recent account security activity',
      description:
        'The 25 most recent sign-ins, failed attempts and security changes, newest first',
    })
    .output(z.array(AccountActivity)),
});

const twoFactorFor = (group: Group) => ({
  twoFactorSetup: route
    .route({
      method: 'POST',
      path: `/${group}/2fa/setup`,
      summary: 'Start two-factor setup',
      description: `A new secret for an authenticator app, in use once \`twoFactorEnable\` gets a code from it. ${NEEDS}`,
    })
    .output(z.object({ secret: z.string(), uri: z.string() })),
  twoFactorEnable: route
    .route({
      method: 'POST',
      path: `/${group}/2fa/enable`,
      summary: 'Turn on two-factor sign-in',
      description: `Confirm the setup with a code from the app; returns recovery codes (shown once) and ends every other session. ${NEEDS}`,
    })
    .input(
      z.object({
        code: z
          .string()
          .trim()
          .regex(/^\d{6}$/),
      }),
    )
    .output(z.object({ recoveryCodes: z.array(z.string()) })),
  twoFactorDisable: route
    .route({
      method: 'POST',
      path: `/${group}/2fa/disable`,
      summary: 'Turn off two-factor sign-in',
      description: `Signing in takes one step again. ${NEEDS}`,
    })
    .output(ok),
  twoFactorRecoveryCodes: route
    .route({
      method: 'POST',
      path: `/${group}/2fa/recovery-codes`,
      summary: 'New recovery codes',
      description: `New recovery codes; the old ones stop working. ${NEEDS}`,
    })
    .output(z.object({ recoveryCodes: z.array(z.string()) })),
});

/**
 * What protects an account: a person's own (`personal`), or a member's where a server has one
 * workspace (`auth`). The same calls for both, so one page serves them.
 */
export const securityFor = (group: Group) => ({
  ...protectionFor(group),
  ...twoFactorFor(group),
});

/** A browser the person is signed in on. */
export const PersonalSession = z.object({
  id: Id,
  /** The one that asks. */
  current: z.boolean(),
  ipAddress: z.string().nullable(),
  userAgent: z.string().nullable(),
  /** The sign-in method they came through; null for a password or an emailed code. */
  method: z.string().nullable(),
  /** What that browser is signed in to from here, by name; empty where erxes signs in by itself. */
  apps: z.array(z.string()),
  createdAt: isoDate(),
  /** When it was last used, to a quarter hour. */
  updatedAt: isoDate(),
});

export type PersonalSession = z.infer<typeof PersonalSession>;

/** An app that works in a workspace in the person's name (OAuth, MCP). */
export const AuthorizedApp = z.object({
  familyId: Id,
  name: z.string(),
  workspace: z.string(),
  createdAt: isoDate(),
});

export type AuthorizedApp = z.infer<typeof AuthorizedApp>;

const personRoute = route.errors({
  EMAIL_NOT_CONFIGURED: ERRORS.EMAIL_NOT_CONFIGURED,
  LAST_LOGIN: ERRORS.LAST_LOGIN,
  TOO_MANY_CODES: ERRORS.TOO_MANY_CODES,
});

export const personalSecurityRoutes = {
  ...securityFor('personal'),
  sendConfirmCode: personRoute
    .route({
      method: 'POST',
      path: '/personal/confirm/code',
      summary: 'Email me a code to confirm with',
      description:
        "Emails a 6-digit code to the account's own address, for `confirm` with `code`. 429 TOO_MANY_CODES past 5 an hour; 409 EMAIL_NOT_CONFIGURED when this server can't send email",
    })
    .output(ok),
  disconnectMethod: personRoute
    .route({
      method: 'POST',
      path: '/personal/sign-in-methods/disconnect',
      summary: 'Disconnect a sign-in method',
      description: `Google, or another method this server offers, stops signing in to this account. 409 LAST_LOGIN when nothing else would; ${NEEDS}`,
    })
    .input(z.object({ method: z.string().min(1).max(40) }))
    .output(ok),
  sessions: personRoute
    .route({
      method: 'GET',
      path: '/personal/sessions',
      summary: 'List where I am signed in',
      description: 'The browsers signed in to this account, the one that asks first.',
    })
    .output(z.array(PersonalSession)),
  endSession: personRoute
    .route({
      method: 'POST',
      path: '/personal/sessions/end',
      summary: 'Sign out of one device',
      description: `End one other session of this account. 404 NOT_FOUND when it ended already or is this one; ${NEEDS}`,
    })
    .input(z.object({ id: Id }))
    .output(ok),
  authorizedApps: personRoute
    .route({
      method: 'GET',
      path: '/personal/authorized-apps',
      summary: 'List the apps that work in my name',
      description:
        'The apps (OAuth, MCP) this person let into any of their workspaces, newest first.',
    })
    .output(z.array(AuthorizedApp)),
  revokeApp: personRoute
    .route({
      method: 'POST',
      path: '/personal/authorized-apps/revoke',
      summary: 'Stop an app from working in my name',
      description: "The app's access ends at once. 404 NOT_FOUND when it isn't this person's.",
    })
    .input(z.object({ familyId: Id }))
    .output(ok),
};
