import { newId, personalNotes as notes, personalThreads, withAccount } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { rememberWorkspaces } from '~/http/accountSession';
import { type CoreContext, httpOf, unscoped } from '~/orpc';
import { completeAvatarUpload, createAvatarUpload, removeAvatar } from './avatar';
import { history, listThreads, send } from './conversation';
import { acceptPendingInvitation, declinePendingInvitation, leaveWorkspace } from './invitations';
import { claimWorkspaces, unlockWorkspace } from './claim';
import { inboxOf, notificationsIn, readIn, removeIn, sourcesIn } from './inbox';
import { invitationsFor } from './invitationList';
import { askPasskey, signInWithPasskey } from './passkeys';
import { deleteOwnWorkspace, deletionOf, restoreOwnWorkspace } from './ownDeletion';
import { identity, updateIdentity } from './profile';
import { authorize, complete, inspectConnection } from './resources';
import { securityRoutes } from './security';
import { personOf } from './session';
import { startWithCode, verifyCode } from './signIn';
import { createSpace, joinInvitation } from './spaces';
import { connect, disconnect, vault } from './vault';

const done = async (task: Promise<unknown>) => {
  await task;

  return { ok: true as const };
};

/** For what changes the person's workspaces: the browser's next calls go to the cores of these. */
const moving = async <T>(context: CoreContext, task: Promise<T>) => {
  const result = await task;
  const { req, res } = httpOf(context);

  await rememberWorkspaces(req, res, personOf(context).accountId);

  return result;
};

const api = unscoped.personal;

export const personalRouter = {
  ...securityRoutes,
  start: api.start.handler(({ input }) => startWithCode(input.email)),
  verify: api.verify.handler(({ context, input }) => verifyCode(context, input)),
  passkeyStart: api.passkeyStart.handler(() => askPasskey()),
  signInWithPasskey: api.signInWithPasskey.handler(({ context, input }) =>
    signInWithPasskey(context, input),
  ),
  claim: api.claim.handler(({ context, input }) =>
    moving(context, claimWorkspaces(personOf(context), input.email, input.code)),
  ),
  unlock: api.unlock.handler(({ context, input }) =>
    moving(context, unlockWorkspace(personOf(context), input)),
  ),
  get: api.get.handler(({ context }) => identity(personOf(context))),
  update: api.update.handler(({ context, input }) =>
    done(updateIdentity(personOf(context), input)),
  ),
  create: api.create.handler(({ context, input }) =>
    moving(context, createSpace(personOf(context), input.name)),
  ),
  join: api.join.handler(({ context, input }) =>
    moving(context, joinInvitation(personOf(context), input.token)),
  ),
  avatarUpload: api.avatarUpload.handler(({ context, input }) =>
    createAvatarUpload(personOf(context), input),
  ),
  avatarComplete: api.avatarComplete.handler(({ context, input }) =>
    completeAvatarUpload(personOf(context), input.token),
  ),
  avatarRemove: api.avatarRemove.handler(({ context }) => removeAvatar(personOf(context))),
  invitations: api.invitations.handler(({ context }) => invitationsFor(personOf(context))),
  acceptInvitation: api.acceptInvitation.handler(({ context, input }) =>
    moving(context, acceptPendingInvitation(personOf(context), input.organizationId)),
  ),
  declineInvitation: api.declineInvitation.handler(({ context, input }) =>
    done(declinePendingInvitation(personOf(context), input.organizationId)),
  ),
  inbox: api.inbox.handler(({ context, input }) => inboxOf(personOf(context), input)),
  notifications: api.notifications.handler(({ context, input }) =>
    notificationsIn(personOf(context), input),
  ),
  notificationSources: api.notificationSources.handler(({ context, input }) =>
    sourcesIn(personOf(context), input.organizationId, input.language),
  ),
  readNotifications: api.readNotifications.handler(({ context, input }) =>
    readIn(personOf(context), input),
  ),
  removeNotification: api.removeNotification.handler(({ context, input }) =>
    removeIn(personOf(context), input),
  ),
  leave: api.leave.handler(({ context, input }) =>
    done(moving(context, leaveWorkspace(personOf(context), input.organizationId))),
  ),
  deletion: api.deletion.handler(({ context, input }) =>
    deletionOf(personOf(context), input.organizationId),
  ),
  deleteWorkspace: api.deleteWorkspace.handler(({ context, input }) =>
    done(moving(context, deleteOwnWorkspace(personOf(context), input))),
  ),
  restoreWorkspace: api.restoreWorkspace.handler(({ context, input }) =>
    done(moving(context, restoreOwnWorkspace(personOf(context), input.organizationId))),
  ),
  authorize: api.authorize.handler(({ context }) => authorize(personOf(context).accountId)),
  callback: api.callback.handler(({ context, input }) =>
    done(complete(personOf(context).accountId, input)),
  ),
  inspect: api.inspect.handler(({ context, input }) =>
    inspectConnection(personOf(context).accountId, input.id),
  ),
  vault: api.vault.handler(({ context }) => vault(personOf(context).accountId)),
  connect: api.connect.handler(({ context, input }) =>
    done(connect(personOf(context).accountId, input)),
  ),
  disconnect: api.disconnect.handler(({ context, input }) =>
    done(disconnect(personOf(context).accountId, input.id)),
  ),
  notes: api.notes.handler(({ context }) =>
    withAccount(personOf(context).accountId, (tx) =>
      tx.select().from(notes).orderBy(notes.kind, notes.name),
    ),
  ),
  remember: api.remember.handler(({ context, input }) =>
    done(
      withAccount(personOf(context).accountId, (tx) =>
        tx
          .insert(notes)
          .values({ id: newId(), ...input })
          .onConflictDoUpdate({
            target: [notes.accountId, notes.kind, notes.name],
            set: { content: input.content, updatedAt: sql`now()` },
          }),
      ),
    ),
  ),
  forget: api.forget.handler(({ context, input }) =>
    done(
      withAccount(personOf(context).accountId, (tx) =>
        tx.delete(notes).where(eq(notes.id, input.id)),
      ),
    ),
  ),
  threads: api.threads.handler(({ context }) => listThreads(personOf(context))),
  history: api.history.handler(({ context, input }) => history(personOf(context), input.id)),
  remove: api.remove.handler(({ context, input }) =>
    done(
      withAccount(personOf(context).accountId, (tx) =>
        tx.delete(personalThreads).where(eq(personalThreads.id, input.id)),
      ),
    ),
  ),
  send: api.send.handler(({ context, input }) => send(personOf(context), input)),
};
