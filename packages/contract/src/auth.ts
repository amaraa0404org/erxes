import { z } from 'zod';
import { appearanceContract } from './authAppearance';
import { base, OrganizationId, Subdomain } from './authBase';
import { Session } from './authSession';
import { signInContract, SignInMethod } from './authSignIn';
import { twoFactorContract } from './authTwoFactor';
import { workspaceContract } from './authWorkspace';
import { isoDate } from './common';
import { NewPassword } from './values';
import { OrganizationRegion } from './organizations';

export const authContract = {
  setupStatus: base
    .route({
      method: 'GET',
      path: '/setup',
      summary: 'Check whether setup is needed',
      description:
        'Whether this installation still needs its first organisation and owner, and how people sign in to it',
    })
    .output(
      z.object({
        required: z.boolean(),
        /** Anyone may sign up and create a workspace. */
        registration: z.boolean(),
        /** One address serves every workspace, and people sign in as themselves. */
        multiOrg: z.boolean(),
        /** People sign in at a server of its own: send the browser here, with `next` and `lang`. */
        signInPage: z.string().nullable(),
        /** What the sign-in screen offers. */
        signIn: z.object({
          password: z.boolean(),
          /** A code emailed to the address (`personal.start`). */
          emailCode: z.boolean(),
          methods: z.array(SignInMethod),
          /** Some emails sign in at their company: `signInAt` tells which. */
          byEmail: z.boolean(),
        }),
      }),
    ),
  setup: base
    .route({
      method: 'POST',
      path: '/setup',
      successStatus: 201,
      summary: 'Set up the first organisation',
      description:
        'First run: create the organisation and its owner, and sign in. 409 SETUP_DONE once an organisation exists; 403 SETUP_DISABLED where organisations come from the SaaS side',
    })
    .input(
      OrganizationRegion.extend({
        organizationName: z.string().trim().min(1).max(100),
        /** Defaults to one made from the name. */
        subdomain: z
          .string()
          .trim()
          .toLowerCase()
          .regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/, 'letters, digits and dashes')
          .optional(),
        firstName: z.string().trim().min(1).max(100),
        lastName: z.string().trim().max(100).optional(),
        email: z.string().trim().check(z.email()).max(254),
        password: NewPassword,
      }),
    )
    .output(Session),
  requestPasswordReset: base
    .route({
      method: 'POST',
      path: '/auth/password-reset',
      summary: 'Email a password reset link',
      description:
        'Always answers ok: it never tells whether an email has an account. With no organisation named, each organisation that has the email sends its own link',
    })
    .input(
      z.object({
        email: z.string().trim().check(z.email()).max(254),
        subdomain: Subdomain,
        organizationId: OrganizationId,
      }),
    )
    .output(z.object({ ok: z.literal(true) })),
  resetPassword: base
    .route({
      method: 'POST',
      path: '/auth/password-reset/confirm',
      summary: 'Reset a password',
      description: "Set a new password with the emailed link's token; signs in",
    })
    .input(z.object({ token: z.string().min(10).max(300), password: NewPassword }))
    .output(Session),
  invitation: base
    .route({
      method: 'GET',
      path: '/auth/invitation',
      summary: 'Get an invitation',
      description: 'What an invitation link is for (organisation, email), to show before accepting',
    })
    .input(z.object({ token: z.string().min(10).max(300) }))
    .output(
      z.object({ organization: z.string(), email: z.string(), inviter: z.string().nullable() }),
    ),
  acceptInvitation: base
    .route({
      method: 'POST',
      path: '/auth/invitation/accept',
      summary: 'Accept an invitation',
      description: 'Accept an invitation: choose a password; signs in',
    })
    .input(
      z.object({
        token: z.string().min(10).max(300),
        password: NewPassword,
        firstName: z.string().trim().max(100).optional(),
        lastName: z.string().trim().max(100).optional(),
      }),
    )
    .output(Session),
  ...signInContract,
  ...twoFactorContract,
  ...workspaceContract,
  ...appearanceContract,
  signOutEverywhere: base
    .route({
      method: 'POST',
      path: '/auth/sign-out-everywhere',
      summary: 'Sign out everywhere',
      description: 'End every session of the signed-in member, on every device',
    })
    .output(z.object({ ok: z.literal(true) })),
  signOut: base
    .route({
      method: 'POST',
      path: '/auth/sign-out',
      summary: 'Sign out',
      description: 'Sign out; clears the session cookie',
    })
    .output(z.object({ ok: z.literal(true) })),
  me: base
    .route({
      method: 'GET',
      path: '/auth/me',
      summary: 'Get the signed-in member',
      description: 'The signed-in team member and their organisation',
    })
    .output(Session),
  onboarded: base
    .route({
      method: 'POST',
      path: '/auth/onboarded',
      summary: 'Finish onboarding',
      description: 'The signed-in member finished the welcome steps (on every browser)',
    })
    .output(Session),
  changePassword: base
    .route({
      method: 'POST',
      path: '/auth/password',
      summary: 'Change my password',
      description:
        'Change my own password, or set my first one (no current one then). 400 WRONG_PASSWORD when the current one is wrong or missing; SAME_PASSWORD when unchanged',
    })
    .input(
      z.object({
        /** Left out by a member who has no password yet (`Session.hasPassword`). */
        currentPassword: z.string().min(1).max(200).optional(),
        newPassword: NewPassword,
      }),
    )
    .output(z.object({ ok: z.literal(true) })),
  signIns: base
    .route({
      method: 'GET',
      path: '/auth/sign-ins',
      summary: 'List my recent sign-ins',
      description: 'My 15 most recent sign-ins and failed attempts, newest first',
    })
    .output(
      z.object({
        data: z
          .array(
            z.object({
              id: z.string(),
              success: z.boolean(),
              ip: z.string().nullable(),
              userAgent: z.string().nullable(),
              createdAt: isoDate(),
            }),
          )
          .max(15),
      }),
    ),
};
