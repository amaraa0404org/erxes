import { AVATAR_CONTENT_TYPES } from '@erxes/core-db/enums';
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
  /** Its logo's address, open to anyone; null when it has none. */
  logoUrl: z.string().nullable(),
  /** The role they would have, by its name. */
  role: z.string(),
  /** Who invites: their name, or their email without one. */
  inviter: z.string().nullable(),
  expiresAt: isoDate(),
});

export type PendingInvitation = z.infer<typeof PendingInvitation>;

/** Profile avatar, workspace invitations and leaving. */
export const personalAccountRoutes = {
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
};
