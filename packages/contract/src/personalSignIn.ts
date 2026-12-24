import { z } from 'zod';
import { base } from './authBase';
import { Id } from './common';
import { ERRORS } from './errors';
import { NewPassword } from './values';

const route = base.errors({
  EMAIL_NOT_CONFIGURED: ERRORS.EMAIL_NOT_CONFIGURED,
  SIGN_IN_UNAVAILABLE: ERRORS.SIGN_IN_UNAVAILABLE,
  TOO_MANY_CODES: ERRORS.TOO_MANY_CODES,
});

const ok = z.object({ ok: z.literal(true) });

const Email = z.string().trim().toLowerCase().check(z.email()).max(254);

const EmailedCode = z
  .string()
  .trim()
  .regex(/^\d{6}$/);

const FullName = z.string().trim().min(1).max(100);

/** A proved email with no account yet: `register` with the ticket within 30 minutes. */
export const SignUpTicket = z.object({
  ticket: z.string(),
  email: z.string(),
  /** The name another service gave, to start the form from. */
  fullName: z.string().nullable(),
  /** The workspaces this email is invited to. */
  invitations: z.array(z.object({ orgId: Id, organization: z.string() })),
});

export type SignUpTicket = z.infer<typeof SignUpTicket>;

/** Signing in and up as a person, on a server many workspaces share (CORE_MULTI_ORG). */
export const personalSignInRoutes = {
  start: route
    .route({
      method: 'POST',
      path: '/personal/start',
      summary: 'Email a sign-in code',
      description:
        "Emails a 6-digit code that signs in, signs up or replaces a forgotten password. Answers the same whether or not the email has an account. `redirect` instead when the email's own sign-in method must be used: send the browser there. 429 TOO_MANY_CODES past 5 an hour; 409 EMAIL_NOT_CONFIGURED when this server can't send email",
    })
    .input(z.object({ email: Email }))
    .output(z.union([z.object({ redirect: z.string() }), ok])),
  verify: route
    .route({
      method: 'POST',
      path: '/personal/verify',
      summary: 'Sign in with an emailed code',
      description:
        'Signs in (`personal`), asks for the second step (`twoFactorRequired`), or answers a sign-up ticket for an email with no account. `proof` is what a password sign-in answered: it keeps that password. `newPassword` replaces a forgotten one. 400 WRONG_CODE for a wrong or expired code, 5 tries each; 409 NOT_ENABLED when the email has no account and nobody may sign up',
    })
    .input(
      z.object({
        email: Email,
        code: EmailedCode,
        proof: z.string().min(10).max(2000).optional(),
        newPassword: NewPassword.optional(),
      }),
    )
    .output(
      z.union([
        z.object({ personal: z.literal(true) }),
        z.object({ twoFactorRequired: z.literal(true), challenge: z.string() }),
        SignUpTicket,
      ]),
    ),
  ticket: route
    .route({
      method: 'POST',
      path: '/personal/ticket',
      summary: 'Read a sign-up ticket',
      description:
        'Whom a sign-up ticket is for, when another service (Google) signed them in and they have no account yet. 400 INVALID_LINK once it expired or was used',
    })
    .input(z.object({ ticket: z.string().min(10).max(4000) }))
    .output(SignUpTicket),
  register: route
    .route({
      method: 'POST',
      path: '/personal/register',
      summary: 'Create a personal account',
      description:
        'Creates the account a sign-up ticket is for and signs in. Without a password, they sign in with emailed codes or the service they came from. 409 TAKEN when the email got an account meanwhile',
    })
    .input(
      z.object({
        ticket: z.string().min(10).max(4000),
        fullName: FullName,
        password: NewPassword.optional(),
      }),
    )
    .output(ok),
  password: route
    .route({
      method: 'POST',
      path: '/personal/password',
      summary: 'Set my password and end other sessions',
      description:
        'Prove it is you with the current password, or with a code emailed by `start`: the only way for an account that has none. Every other session ends. 400 WRONG_PASSWORD, WRONG_CODE or SAME_PASSWORD',
    })
    .input(
      z
        .object({
          currentPassword: z.string().min(1).max(200).optional(),
          code: EmailedCode.optional(),
          newPassword: NewPassword,
        })
        .refine(
          (input) => Boolean(input.currentPassword) !== Boolean(input.code),
          'the current password or an emailed code',
        ),
    )
    .output(ok),
  disconnectMethod: route
    .errors({ LAST_LOGIN: ERRORS.LAST_LOGIN })
    .route({
      method: 'POST',
      path: '/personal/sign-in-methods/disconnect',
      summary: 'Disconnect a sign-in method',
      description:
        'Google, or another method this server offers, stops signing in to this account. 409 LAST_LOGIN when nothing else would',
    })
    .input(z.object({ method: z.string().min(1).max(40) }))
    .output(ok),
  claim: route
    .route({
      method: 'POST',
      path: '/personal/claim',
      summary: 'Add workspaces from another email',
      description:
        "Adds the workspaces where another email of yours is an active member, proved with a code emailed there by `start`. `locked` are the ones whose member has two-factor sign-in: `unlock` each. 404 NOT_FOUND when that email is in no workspace that isn't here already",
    })
    .input(z.object({ email: Email, code: EmailedCode }))
    .output(
      z.object({
        added: z.array(z.object({ orgId: Id, name: z.string() })),
        locked: z.array(z.object({ orgId: Id, name: z.string(), ticket: z.string() })),
      }),
    ),
  unlock: route
    .route({
      method: 'POST',
      path: '/personal/unlock',
      summary: 'Add a workspace that has two-factor sign-in',
      description:
        "Adds the workspace of a `locked` ticket with a code from that member's authenticator app, or a recovery code",
    })
    .input(
      z
        .object({
          ticket: z.string().min(10).max(2000),
          code: EmailedCode.optional(),
          recoveryCode: z.string().trim().min(8).max(40).optional(),
        })
        .refine((value) => Boolean(value.code || value.recoveryCode), 'a code or a recovery code'),
    )
    .output(z.object({ orgId: Id })),
};
