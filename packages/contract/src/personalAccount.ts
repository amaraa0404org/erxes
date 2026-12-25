import { ACCOUNT_EVENT_ACTIONS, AVATAR_CONTENT_TYPES } from '@erxes/core-db/enums';
import { z } from 'zod';
import { base } from './authBase';
import { Id, isoDate } from './common';
import { ERRORS } from './errors';

const route = base.errors({
  LAST_OWNER: ERRORS.LAST_OWNER,
  UPLOAD_INCOMPLETE: ERRORS.UPLOAD_INCOMPLETE,
  UPLOAD_CHANGED: ERRORS.UPLOAD_CHANGED,
});

const ok = z.object({ ok: z.literal(true) });

export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
export const AvatarContentType = z.enum(AVATAR_CONTENT_TYPES);

export const PendingInvitation = z.object({
  orgId: Id,
  organization: z.string(),
  role: z.string(),
  inviter: z.string().nullable(),
  expiresAt: isoDate(),
});

export type PendingInvitation = z.infer<typeof PendingInvitation>;

export const PersonalActivity = z.object({
  id: Id,
  action: z.enum(ACCOUNT_EVENT_ACTIONS),
  ip: z.string().nullable(),
  userAgent: z.string().nullable(),
  method: z.string().nullable(),
  fields: z.array(z.string()).optional(),
  createdAt: isoDate(),
});

export type PersonalActivity = z.infer<typeof PersonalActivity>;

export const AuthorizedApp = z.object({
  familyId: Id,
  orgId: Id,
  orgName: z.string(),
  clientId: z.string(),
  clientName: z.string(),
  scope: z.string(),
  createdAt: isoDate(),
  expiresAt: isoDate(),
});

export type AuthorizedApp = z.infer<typeof AuthorizedApp>;

/** A browser the person is signed in on. */
export const PersonalSession = z.object({
  id: Id,
  /** The one that asks. */
  current: z.boolean(),
  ipAddress: z.string().nullable(),
  userAgent: z.string().nullable(),
  /** The sign-in method they came through; null for a password or an emailed code. */
  method: z.string().nullable(),
  createdAt: isoDate(),
  /** When it was last used, to a quarter hour. */
  updatedAt: isoDate(),
});

export type PersonalSession = z.infer<typeof PersonalSession>;

/** Profile avatar, workspace invitations/leave, security activity and authorized OAuth apps. */
export const personalAccountRoutes = {
  sessions: route
    .route({
      method: 'GET',
      path: '/personal/sessions',
      summary: 'List where I am signed in',
      description: 'The browsers signed in to this account, the one that asks first.',
    })
    .output(z.array(PersonalSession)),
  endSession: route
    .route({
      method: 'POST',
      path: '/personal/sessions/end',
      summary: 'Sign out of one device',
      description:
        'End one other session of this account. 404 NOT_FOUND when it ended already or is this one.',
    })
    .input(z.object({ id: Id }))
    .output(ok),
  endSessions: route
    .route({
      method: 'POST',
      path: '/personal/end-sessions',
      summary: 'Sign out of every device',
      description: 'End every personal account session and retain all workspace memberships.',
    })
    .output(ok),
  avatarUpload: route
    .route({
      method: 'POST',
      path: '/personal/avatar/upload',
      summary: 'Start a personal avatar upload',
      description:
        'Return a short-lived upload target and signed completion token for a profile photo.',
    })
    .input(z.object({ contentType: AvatarContentType, size: z.int().min(1).max(AVATAR_MAX_BYTES) }))
    .output(
      z.object({
        token: z.string(),
        upload: z.object({
          method: z.literal('PUT'),
          url: z.string(),
          headers: z.record(z.string(), z.string()),
        }),
      }),
    ),
  avatarComplete: route
    .route({
      method: 'POST',
      path: '/personal/avatar/complete',
      summary: 'Finish a personal avatar upload',
      description: 'Verify the uploaded bytes, promote the avatar and update every workspace.',
    })
    .input(z.object({ token: z.string().min(10).max(2000) }))
    .output(z.object({ avatarUrl: z.string() })),
  avatarRemove: route
    .route({
      method: 'POST',
      path: '/personal/avatar/remove',
      summary: 'Remove my profile picture',
      description: 'Clear the personal avatar from this account and every workspace.',
    })
    .output(ok),
  invitations: route
    .route({
      method: 'GET',
      path: '/personal/invitations',
      summary: 'List pending workspace invitations',
      description: 'Return active, unexpired invitations addressed to the signed-in email.',
    })
    .output(z.array(PendingInvitation)),
  acceptInvitation: route
    .route({
      method: 'POST',
      path: '/personal/invitations/accept',
      summary: 'Accept a pending workspace invitation',
      description:
        'Accept the pending invitation in the named organisation and attach it to this account.',
    })
    .input(z.object({ organizationId: Id }))
    .output(z.object({ orgId: Id })),
  declineInvitation: route
    .route({
      method: 'POST',
      path: '/personal/invitations/decline',
      summary: 'Decline a pending workspace invitation',
      description: 'Decline and cancel the pending invitation in the named organisation.',
    })
    .input(z.object({ organizationId: Id }))
    .output(ok),
  leave: route
    .route({
      method: 'POST',
      path: '/personal/leave',
      summary: 'Leave a workspace',
      description:
        'Deactivate your membership in a workspace and remove it from this account. Refuses if you are the sole active owner.',
    })
    .input(z.object({ organizationId: Id }))
    .output(ok),
  activity: route
    .route({
      method: 'GET',
      path: '/personal/activity',
      summary: 'List recent account security activity',
      description:
        'Return recent sign-ins, failed attempts and security changes on this personal account.',
    })
    .output(z.array(PersonalActivity)),
  authorizedApps: route
    .route({
      method: 'GET',
      path: '/personal/authorized-apps',
      summary: 'List authorized apps across workspaces',
      description:
        'Return active OAuth and MCP sessions granted by this person in any accessible workspace.',
    })
    .output(z.array(AuthorizedApp)),
  revokeApp: route
    .route({
      method: 'POST',
      path: '/personal/authorized-apps/revoke',
      summary: 'Revoke an authorized app session',
      description:
        'Revoke a refresh-token family granted by this person in one of their workspaces.',
    })
    .input(z.object({ organizationId: Id, familyId: Id }))
    .output(ok),
};
