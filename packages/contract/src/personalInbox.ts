import { LANGUAGES, NOTIFICATION_PRIORITIES } from '@erxes/core-db/enums';
import { z } from 'zod';
import { base } from './authBase';
import { cursorPageOf, CursorQuery, Id, QueryFlag } from './common';
import { INBOX_NEWEST, UNREAD_MAX } from './notificationGroups';
import { MarkReadInput, Notification } from './notifications';
import { PendingInvitation } from './personalAccount';

const Unread = z.int().max(UNREAD_MAX);

/** A notification of one of the person's workspaces, with who and what sent it. */
export const PersonalNotification = Notification.extend({
  orgId: Id,
  /** The team member it is from; null when a plugin or erxes sent it. */
  actorName: z.string().nullable(),
  actorAvatarUrl: z.string().nullable(),
  /** The plugin whose inbox it is in, and its icon's name; null for erxes' own. */
  pluginName: z.string().nullable(),
  pluginIcon: z.string().nullable(),
});

export type PersonalNotification = z.infer<typeof PersonalNotification>;

const InboxWorkspace = z.object({
  orgId: Id,
  name: z.string(),
  logoUrl: z.string().nullable(),
  unread: Unread,
  notifications: z.array(PersonalNotification).max(INBOX_NEWEST),
});

export type InboxWorkspace = z.infer<typeof InboxWorkspace>;

const PersonalInbox = z.object({
  workspaces: z.array(InboxWorkspace),
  invitations: z.array(PendingInvitation),
  /** Desktop notifications in the person's browsers (each browser also asks permission). */
  browser: z.boolean(),
});

export type PersonalInbox = z.infer<typeof PersonalInbox>;

/** One plugin's inbox in a workspace, or erxes' own (`core`, without a name). */
const NotificationSource = z.object({
  source: z.string(),
  name: z.string().nullable(),
  icon: z.string().nullable(),
  unread: Unread,
});

export type NotificationSource = z.infer<typeof NotificationSource>;

const Filters = z.object({
  unread: QueryFlag.optional(),
  priority: z.enum(NOTIFICATION_PRIORITIES).optional(),
  /** Plugins' notifications read in this language, when they came with a translation. */
  language: z.enum(LANGUAGES).optional(),
});

const workspace = z.object({ organizationId: Id });

/** The person's notifications in every workspace this session opens now, and invitations to more. */
export const personalInboxRoutes = {
  inbox: base
    .route({
      method: 'GET',
      path: '/personal/inbox',
      summary: 'Get my notifications by workspace',
      description:
        'For each workspace I can open now, by name: how many are unread (counted up to 100) and the newest 10 that match. Also the invitations waiting for me',
    })
    .input(Filters)
    .output(PersonalInbox),
  notifications: base
    .route({
      method: 'GET',
      path: '/personal/notifications',
      summary: 'List my notifications in a workspace',
      description:
        'Newest first, of one workspace or one inbox (`source`) in it. 403 WORKSPACE_UNAVAILABLE when this session can’t open it now',
    })
    .input(
      CursorQuery.extend(Filters.shape)
        .extend(workspace.shape)
        .extend({
          source: z.string().trim().max(40).optional(),
        }),
    )
    .output(cursorPageOf(PersonalNotification)),
  notificationSources: base
    .route({
      method: 'GET',
      path: '/personal/notifications/sources',
      summary: 'List my inboxes in a workspace',
      description:
        'erxes’ own inbox and one for each plugin that is installed or has notified me, with how many are unread (counted up to 100). 403 WORKSPACE_UNAVAILABLE when this session can’t open it now',
    })
    .input(workspace.extend({ language: Filters.shape.language }))
    .output(z.object({ data: z.array(NotificationSource).max(1000) })),
  readNotifications: base
    .route({
      method: 'POST',
      path: '/personal/notifications/read',
      summary: 'Mark my notifications read',
      description:
        'Mark some (`ids`), one inbox’s (`source`), one workspace’s (`organizationId`) or all of my notifications read, or unread with `read: false`. 403 WORKSPACE_UNAVAILABLE when this session can’t open that workspace now',
    })
    .input(MarkReadInput.extend(workspace.partial().shape))
    .output(z.object({ updated: z.int() })),
  removeNotification: base
    .route({
      method: 'POST',
      path: '/personal/notifications/remove',
      summary: 'Remove one of my notifications',
      description:
        'Remove a notification of mine in a workspace. 404 NOT_FOUND when it is gone or not mine, 403 WORKSPACE_UNAVAILABLE when this session can’t open that workspace now',
    })
    .input(workspace.extend({ id: Id }))
    .output(z.object({ ok: z.literal(true) })),
};
