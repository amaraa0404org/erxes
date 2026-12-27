import { z } from 'zod';
import { securityFor } from './accountSecurity';
import { appearanceContract } from './authAppearance';
import { base, OrganizationId, Subdomain } from './authBase';
import { organizationsContract } from './authOrganizations';
import { Session } from './authSession';
import { signInContract, SignInMethod } from './authSignIn';
import { workspaceContract } from './authWorkspace';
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
          /** The host people's passkeys belong to; null where they don't sign in with them. */
          passkeys: z.string().nullable(),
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
        'First run: create the organisation and its owner, and sign in. `timezone` sets its clock, and its country when none is given; an unknown zone is taken as UTC. 409 SETUP_DONE once an organisation exists; 403 SETUP_DISABLED where organisations come from the SaaS side',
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
        timezone: z.string().max(60).optional(),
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
  ...securityFor('auth'),
  ...workspaceContract,
  ...organizationsContract,
  ...appearanceContract,
  signOut: base
    .route({
      method: 'POST',
      path: '/auth/sign-out',
      summary: 'Sign out',
      description: 'Sign out; clears the session cookie',
    })
    .output(
      z.object({
        ok: z.literal(true),
        /** The organisations it signed out of: in others somebody may still be signed in. */
        workspaces: z.array(z.string()),
      }),
    ),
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
};
