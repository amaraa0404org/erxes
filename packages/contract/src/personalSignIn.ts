import { z } from 'zod';
import { base } from './authBase';
import { Id } from './common';
import { ERRORS } from './errors';
import { Username } from './username';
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
        'Signs in (`personal`) or asks for the second step (`twoFactorRequired`). An email with no account gets one: `introduce` gives it a name. `newPassword` replaces a forgotten one. 400 WRONG_CODE for a wrong or expired code, 5 tries each; 409 NOT_ENABLED when the email has no account and nobody may sign up',
    })
    .input(
      z.object({
        email: Email,
        code: EmailedCode,
        newPassword: NewPassword.optional(),
      }),
    )
    .output(
      z.union([
        z.object({ personal: z.literal(true) }),
        z.object({ twoFactorRequired: z.literal(true), challenge: z.string() }),
      ]),
    ),
  introduce: route
    .route({
      method: 'POST',
      path: '/personal/introduce',
      summary: 'Say who I am, after signing up',
      description:
        'The name of an account an emailed code just made (`get` answers `fullName: null`), their username (else one made from the name), and a password if they want one. Without a password, they sign in with emailed codes or a connected service. 409 TAKEN when someone has the username. Once: 403 NOT_ALLOWED when the account has a name',
    })
    .input(
      z.object({
        fullName: FullName,
        username: Username.optional(),
        password: NewPassword.optional(),
      }),
    )
    .output(ok),
  suggestUsername: route
    .route({
      method: 'GET',
      path: '/personal/username',
      summary: 'Suggest a username',
      description: 'A username made from a full name that nobody has',
    })
    .input(z.object({ fullName: FullName }))
    .output(z.object({ username: Username })),
  checkUsername: route
    .route({
      method: 'GET',
      path: '/personal/username/check',
      summary: 'Check a username',
      description:
        'Whether I may take this username: nobody else on the server has it, and it isn’t reserved',
    })
    .input(z.object({ username: Username }))
    .output(z.object({ free: z.boolean() })),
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
