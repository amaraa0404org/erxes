import { newId, personalNotes as notes, personalThreads, withAccount } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { SESSION_COOKIE, sessionCookieOptions } from '~/http/cookies';
import { type CoreContext, httpOf, unscoped } from '~/orpc';
import { listActivity } from './activity';
import { completeAvatarUpload, createAvatarUpload, removeAvatar } from './avatar';
import { history, listThreads, send } from './conversation';
import {
  acceptPendingInvitation,
  declinePendingInvitation,
  leaveWorkspace,
  listPendingInvitations,
} from './invitations';
import { register, replacePassword, resetAccount } from './login';
import {
  connectMembership,
  createSpace,
  identity,
  joinInvitation,
  removeMembership,
  updateIdentity,
} from './memberships';
import { listAuthorizedApps, revokeAuthorizedApp } from './oauthApps';
import { authorize, complete, inspectConnection } from './resources';
import { challengeFor, securityRoutes } from './security';
import { upgrade } from './upgrade';
import { issueAccount, personOf } from './session';
import { connect, disconnect, vault } from './vault';

const done = async (task: Promise<unknown>) => {
  await task;

  return { ok: true as const };
};

const start = async (context: CoreContext, login: { accountId: string; sessionVersion: number }) =>
  done(issueAccount(context, login.accountId, login.sessionVersion));

const api = unscoped.personal;

export const personalRouter = {
  ...securityRoutes,
  register: api.register.handler(async ({ context, input }) =>
    start(context, await register(input)),
  ),
  reset: api.reset.handler(async ({ context, input }) => {
    const row = await resetAccount(input.token, input.password);

    return (await challengeFor(row)) ?? start(context, row);
  }),
  get: api.get.handler(({ context }) => identity(personOf(context))),
  update: api.update.handler(({ context, input }) =>
    done(updateIdentity(personOf(context), input)),
  ),
  password: api.password.handler(async ({ context, input }) => {
    const person = personOf(context);

    if (person.home)
      return start(context, await upgrade(person, input.currentPassword, input.newPassword));

    return start(context, await replacePassword(person, input.currentPassword, input.newPassword));
  }),
  create: api.create.handler(({ context, input }) => createSpace(personOf(context), input.name)),
  join: api.join.handler(({ context, input }) => joinInvitation(personOf(context), input.token)),
  link: api.link.handler(({ context, input }) => done(connectMembership(personOf(context), input))),
  unlink: api.unlink.handler(({ context, input }) =>
    done(removeMembership(personOf(context), input.organizationId)),
  ),
  avatarUpload: api.avatarUpload.handler(({ context, input }) =>
    createAvatarUpload(personOf(context), input),
  ),
  avatarComplete: api.avatarComplete.handler(({ context, input }) =>
    completeAvatarUpload(personOf(context), input.token),
  ),
  avatarRemove: api.avatarRemove.handler(({ context }) => removeAvatar(personOf(context))),
  invitations: api.invitations.handler(({ context }) => listPendingInvitations(personOf(context))),
  acceptInvitation: api.acceptInvitation.handler(({ context, input }) =>
    acceptPendingInvitation(personOf(context), input.organizationId),
  ),
  declineInvitation: api.declineInvitation.handler(({ context, input }) =>
    done(declinePendingInvitation(personOf(context), input.organizationId)),
  ),
  leave: api.leave.handler(async ({ context, input }) => {
    const result = await leaveWorkspace(personOf(context), input.organizationId);

    if (result.endedHomeSession) {
      const { req, res } = httpOf(context);
      res.clearCookie(SESSION_COOKIE, { ...sessionCookieOptions(req), maxAge: undefined });
    }

    return { ok: true as const };
  }),
  activity: api.activity.handler(({ context }) => listActivity(personOf(context).accountId)),
  authorizedApps: api.authorizedApps.handler(({ context }) =>
    listAuthorizedApps(personOf(context)),
  ),
  revokeApp: api.revokeApp.handler(({ context, input }) =>
    done(revokeAuthorizedApp(personOf(context), input)),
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
