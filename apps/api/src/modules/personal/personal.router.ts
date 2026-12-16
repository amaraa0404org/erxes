import { newId, personalNotes as notes, personalThreads, withAccount } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { type CoreContext, unscoped } from '~/orpc';
import { history, listThreads, send } from './conversation';
import { register, replacePassword, resetAccount } from './login';
import {
  connectMembership,
  createSpace,
  identity,
  joinInvitation,
  removeMembership,
  updateIdentity,
} from './memberships';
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
