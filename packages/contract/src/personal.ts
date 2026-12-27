import { PERSONAL_NOTE_KINDS, PERSONAL_MESSAGE_ROLES } from '@erxes/core-db/enums';
import { z } from 'zod';
import { base } from './authBase';
import { personalSecurityRoutes } from './accountSecurity';
import { Id, isoDate } from './common';
import { ERRORS } from './errors';
import { ServerPage } from './extensions';
import { personalAccountRoutes } from './personalAccount';
import { personalInboxRoutes } from './personalInbox';
import { PersonalProfile, ProfileChange } from './personalProfile';
import { personalPasskeyRoutes } from './personalPasskeys';
import { LockedWorkspace, personalSignInRoutes } from './personalSignIn';
import { DeletedWorkspace, personalWorkspaceRoutes } from './personalWorkspaces';
import { Workspace } from './workspaces';

const route = base.errors({
  NOT_CONNECTED: ERRORS.NOT_CONNECTED,
  OUT_OF_AI_CREDITS: ERRORS.OUT_OF_AI_CREDITS,
  SIGN_IN_UNAVAILABLE: ERRORS.SIGN_IN_UNAVAILABLE,
});

const name = z.string().trim().min(1).max(100);
const ok = z.object({ ok: z.literal(true) });

const identity = PersonalProfile.extend({
  email: z.string(),
  hasPassword: z.boolean(),
  twoFactor: z.boolean(),
  /** This server lets people create workspaces, up to `workspaceLimit` of their own. */
  canCreate: z.boolean(),
  ownedWorkspaces: z.int(),
  workspaceLimit: z.int(),
  /** This server bills workspaces: each has a Billing page. */
  billingEnabled: z.boolean(),
  /** This server has Erxes AI: a workspace's credits pay for people without a provider of their own. */
  erxesAi: z.boolean(),
  /** Pages about the whole server this person may open. */
  serverPages: z.array(ServerPage),
  /**
   * As `contactHost` of `extensions.slots`, which needs a workspace they can open: for the list of
   * their deleted ones.
   */
  contactHost: z.string().nullable(),
  organizations: z.array(Workspace),
  /** Workspaces of theirs that are deleted, until the last day. */
  deleted: z.array(DeletedWorkspace),
  /** Workspaces with this email whose member has two-factor sign-in there: `unlock` each once. */
  locked: z.array(LockedWorkspace),
});

export type PersonalIdentity = z.infer<typeof identity>;

const note = z.object({
  kind: z.enum(PERSONAL_NOTE_KINDS),
  name,
  content: z.string().trim().min(1).max(5000),
});

const byId = z.object({ id: Id });

const thread = byId.extend({
  title: z.string(),
  revision: z.int(),
  updatedAt: isoDate(),
  organizations: z.array(z.string()),
});

const conversation = thread.extend({
  messages: z.array(z.object({ role: z.enum(PERSONAL_MESSAGE_ROLES), text: z.string() })),
});

export type PersonalConversation = z.infer<typeof conversation>;

export const personalContract = {
  ...personalSecurityRoutes,
  ...personalPasskeyRoutes,
  ...personalSignInRoutes,
  ...personalAccountRoutes,
  ...personalInboxRoutes,
  ...personalWorkspaceRoutes,
  get: route
    .route({
      method: 'GET',
      path: '/personal/me',
      summary: 'Get my account and current workspaces',
      description: 'Return the browser account and only its current, verified memberships.',
    })
    .output(identity),
  update: route
    .route({
      method: 'POST',
      path: '/personal/update',
      summary: 'Save personal preferences',
      description:
        'Change account preferences across workspaces. Omitted choices are left unchanged.',
    })
    .input(ProfileChange)
    .output(ok),
  create: route
    .route({
      method: 'POST',
      path: '/personal/workspace',
      summary: 'Create a workspace',
      description:
        'Provision a workspace with the signed-in person as owner when registration is enabled. `timezone` sets its clock, and its country and currency when the zone belongs to one country; an unknown zone is taken as UTC. 400 LIMIT_EXCEEDED once they own `workspaceLimit`; ones they were invited to don’t count',
    })
    .errors({ LIMIT_EXCEEDED: ERRORS.LIMIT_EXCEEDED })
    .input(z.object({ name, timezone: z.string().max(60).optional() }))
    .output(z.object({ orgId: Id })),
  join: route
    .route({
      method: 'POST',
      path: '/personal/join',
      summary: 'Accept a workspace invitation',
      description:
        'Consume a valid invitation for the signed-in email and retain existing memberships.',
    })
    .input(z.object({ token: z.string().min(10).max(300) }))
    .output(z.object({ orgId: Id })),
  authorize: route
    .route({
      method: 'POST',
      path: '/personal/authorize',
      summary: 'Start a private Google sign-in',
      description:
        'Return an account-bound Google consent URL using the configured server application.',
    })
    .output(z.object({ url: z.string() })),
  callback: route
    .route({
      method: 'POST',
      path: '/personal/callback',
      summary: 'Complete a private Google sign-in',
      description:
        'Exchange the code for this account only. The state and proof expire in ten minutes.',
    })
    .input(z.object({ code: z.string().min(1).max(4000), state: z.string().min(1).max(1000) }))
    .output(ok),
  inspect: route
    .route({
      method: 'POST',
      path: '/personal/inspect',
      summary: 'List resources on a private connection',
      description:
        'Read repository names, spreadsheet titles or available MCP tools. Only the signed-in person can use the credential.',
    })
    .input(byId)
    .output(z.array(z.string())),
  vault: route
    .route({
      method: 'GET',
      path: '/personal/vault',
      summary: 'List my connections and available providers',
      description: 'Return supported providers and private connection names without credentials.',
    })
    .output(
      z.object({
        providers: z.array(
          z.object({
            key: z.string(),
            name: z.string(),
            /** Where to get its key. */
            dashboard: z.string().nullable(),
            /** The model a new connection starts on and the catalog's models; none for a non-AI provider. */
            model: z.string().nullable(),
            models: z.array(z.object({ id: z.string(), name: z.string() })),
          }),
        ),
        connections: z.array(
          byId.extend({ key: z.string(), name: z.string(), updatedAt: isoDate() }),
        ),
      }),
    ),
  connect: route
    .route({
      method: 'POST',
      path: '/personal/connect',
      summary: 'Verify and save a private connection',
      description:
        'Check credentials before sealing them for this browser account. Reconnecting replaces the prior key.',
    })
    .input(
      z.object({
        key: name,
        secret: z.string().trim().max(8192),
        url: z
          .string()
          .max(2048)
          .check(z.url({ protocol: /^https$/ }))
          .optional(),
      }),
    )
    .output(ok),
  disconnect: route
    .route({
      method: 'POST',
      path: '/personal/disconnect',
      summary: 'Remove a private connection',
      description: 'Forget a connection owned by this account and clear its model selection.',
    })
    .input(byId)
    .output(ok),
  notes: route
    .route({
      method: 'GET',
      path: '/personal/notes',
      summary: 'List my memory and skills',
      description: 'Return saved instructions for this account only.',
    })
    .output(z.array(note.extend({ id: Id }))),
  remember: route
    .route({
      method: 'POST',
      path: '/personal/remember',
      summary: 'Save a memory or skill',
      description: 'Save or replace the named instruction for future personal chats.',
    })
    .input(note)
    .output(ok),
  forget: route
    .route({
      method: 'POST',
      path: '/personal/forget',
      summary: 'Delete a memory or skill',
      description: 'Remove the selected instruction from future chats.',
    })
    .input(byId)
    .output(ok),
  threads: route
    .route({
      method: 'GET',
      path: '/personal/threads',
      summary: 'List my accessible conversations',
      description: 'Return recent chats whose original permissions still hold.',
    })
    .output(z.array(thread)),
  history: route
    .route({
      method: 'GET',
      path: '/personal/history',
      summary: 'Read a private conversation',
      description: 'Check every original membership and permission before returning messages.',
    })
    .input(byId)
    .output(conversation),
  remove: route
    .route({
      method: 'POST',
      path: '/personal/remove',
      summary: 'Delete a conversation',
      description: 'Delete a chat owned by the signed-in person.',
    })
    .input(byId)
    .output(ok),
  send: route
    .route({
      method: 'POST',
      path: '/personal/send',
      summary: 'Ask my personal assistant',
      description:
        'Use the person’s own provider, or without one the Erxes AI of `workspaceId`, which pays with its credits (402 OUT_OF_AI_CREDITS), and explicitly selected workspace search results. Check access again before saving the response.',
    })
    .input(
      z.object({
        message: z.string().trim().min(1).max(8000),
        threadId: Id.optional(),
        revision: z.int().positive().optional(),
        organizationIds: z.array(Id).max(10).default([]),
        lookup: z.string().trim().max(100).optional(),
        workspaceId: Id.optional(),
      }),
    )
    .output(conversation),
};
