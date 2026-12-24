import { SIGN_IN_METHOD_KINDS } from '@erxes/core-db/enums';
import { z } from 'zod';
import { base, OrganizationId, Subdomain } from './authBase';
import { Session } from './authSession';
import { ERRORS } from './errors';
import { PluginName } from './values';

/** A sign-in's answer: the session, or the second step two-factor members owe. */
const SignedIn = z.union([
  Session,
  /** Two-factor sign-in: send a code with this challenge to `/auth/sign-in/2fa` (5 minutes). */
  z.object({ twoFactorRequired: z.literal(true), challenge: z.string() }),
]);

/** CORE_MULTI_ORG: a person's own account is signed in; it works in every workspace they are in. */
const PersonSignedIn = z.object({ personal: z.literal(true) });

/**
 * CORE_MULTI_ORG: the password is right, and the email was never proved. A code was sent to it:
 * `personal.verify` with the code and this `proof`.
 */
const EmailToConfirm = z.object({ confirmEmail: z.literal(true), proof: z.string() });

/** This email signs in elsewhere (its company's own provider): send the browser to `redirect`. */
const SignInElsewhere = z.object({ redirect: z.string() });

/** A way to sign in besides email, for the sign-in screen. */
export const SignInMethod = z.object({
  id: z.string(),
  /** `redirect`: send the browser to `/core/v1/sign-in/<id>`. `password`: `signInWithMethod`. */
  kind: z.enum(SIGN_IN_METHOD_KINDS),
  label: z.string(),
  icon: z.string().nullable(),
  /** `password`: what the login field asks for. */
  loginLabel: z.string().nullable(),
});

export type SignInMethod = z.infer<typeof SignInMethod>;

const { EMAIL_REQUIRED, PLUGIN_UNREACHABLE, SIGN_IN_UNAVAILABLE } = ERRORS;

/** Every way a member or a person signs in. */
export const signInContract = {
  signIn: base
    .route({
      method: 'POST',
      path: '/auth/sign-in',
      summary: 'Sign in with email and password',
      description:
        'Sets the session cookie. An email several organisations have: 400 ORGANIZATION_REQUIRED, to name one by `subdomain`; under CORE_MULTI_ORG the person signs in to all of them (`personal`), after proving the email once (`confirmEmail`). `redirect` when the email signs in elsewhere',
    })
    .input(
      z.object({
        email: z.string().trim().check(z.email()).max(254),
        password: z.string().min(1).max(200),
        /** Needed only when the address does not name the organisation. */
        subdomain: Subdomain,
        organizationId: OrganizationId,
      }),
    )
    .output(z.union([SignedIn, PersonSignedIn, EmailToConfirm, SignInElsewhere])),
  signInAt: base
    .route({
      method: 'GET',
      path: '/auth/sign-in/at',
      summary: 'Where an email signs in',
      description:
        'For a server whose `setupStatus` says `byEmail`: `redirect` when the email signs in at its company, to ask for no password; null for every other email, known here or not',
    })
    .input(z.object({ email: z.string().trim().check(z.email()).max(254) }))
    .output(z.object({ redirect: z.string().nullable() })),
  signInWithMethod: base
    .errors({ SIGN_IN_UNAVAILABLE })
    .route({
      method: 'POST',
      path: '/auth/sign-in/method',
      summary: 'Sign in with a login and password kept elsewhere',
      description:
        'For a method of kind `password` (`setupStatus`): this server checks the login with its own code. `signUp` is a ticket for `personal.register` when the person has no account yet. 401 INVALID_CREDENTIALS; 400 SIGN_IN_UNAVAILABLE for a method this server lacks',
    })
    .input(
      z.object({
        method: z.string().min(1).max(40),
        login: z.string().trim().min(1).max(200),
        password: z.string().min(1).max(200),
      }),
    )
    .output(z.union([SignedIn, PersonSignedIn, z.object({ signUp: z.string() })])),
  signInProviders: base
    .route({
      method: 'GET',
      path: '/auth/sign-in/providers',
      summary: 'List the ways to sign in besides email',
      description:
        "The organisation's sign-in providers, for the sign-in screen: plugins that check a member's login with another system (a company directory), each with the label to show. The organisation is the one `organizationId` (CORE_MULTI_ORG) or `subdomain` names; without CORE_MULTI_ORG, else the one the address or DEFAULT_SUBDOMAIN names; else a self-hosted server's only one; none when that names none",
    })
    .input(z.object({ subdomain: Subdomain, organizationId: OrganizationId }))
    .output(z.object({ providers: z.array(z.object({ plugin: z.string(), label: z.string() })) })),
  signInWithProvider: base
    .errors({ EMAIL_REQUIRED, PLUGIN_UNREACHABLE, SIGN_IN_UNAVAILABLE })
    .route({
      method: 'POST',
      path: '/auth/sign-in/provider',
      summary: 'Sign in through a sign-in provider',
      description:
        "Sets the session cookie. The plugin named checks the login and password with its system and says who the member is; core signs them in, the first time as a new member. 401 INVALID_CREDENTIALS, 400 SIGN_IN_UNAVAILABLE when the plugin can't sign members in here, 400 EMAIL_REQUIRED or 409 TAKEN when a new member has no email or another member has it, 502 PLUGIN_UNREACHABLE. The organisation is found as `signInProviders` finds it; 400 ORGANIZATION_REQUIRED when that names none",
    })
    .input(
      z.object({
        plugin: PluginName,
        /** What the member types to that system: a username or an email. */
        login: z.string().trim().min(1).max(200),
        password: z.string().min(1).max(200),
        subdomain: Subdomain,
        organizationId: OrganizationId,
      }),
    )
    .output(SignedIn),
  signInTwoFactor: base
    .route({
      method: 'POST',
      path: '/auth/sign-in/2fa',
      summary: 'Sign in with a two-factor code',
      description: "The sign-in's second step: an authenticator code, or a recovery code",
    })
    .input(
      z
        .object({
          challenge: z.string().min(10).max(2000),
          code: z
            .string()
            .trim()
            .regex(/^\d{6}$/)
            .optional(),
          recoveryCode: z.string().trim().min(8).max(40).optional(),
        })
        .refine((value) => Boolean(value.code || value.recoveryCode), 'a code or a recovery code'),
    )
    .output(z.union([Session, PersonSignedIn])),
};
