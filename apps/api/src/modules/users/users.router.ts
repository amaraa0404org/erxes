import { db } from '@erxes/core-db';
import { resendInvitation } from '~/modules/people/personInvitations';
import { inviteUser, inviteUsers } from '~/modules/users/invitations.service';
import {
  getUser,
  listUsers,
  manageMember,
  setUserPassword,
  updateUser,
} from '~/modules/users/users.service';
import { setUserDisabled } from '~/modules/users/userStatus.service';
import { addMember, allowSignIn, stopSignIn } from '~/modules/users/withoutSignIn.service';
import { scoped, unscoped } from '~/orpc';

export const usersRouter = {
  list: scoped.users.list.handler(({ input }) => listUsers(db(), input)),
  get: scoped.users.get.handler(({ input }) => getUser(db(), input.id)),
  invite: unscoped.users.invite.handler(({ input }) => inviteUser(input)),
  inviteMany: unscoped.users.inviteMany.handler(({ input }) => inviteUsers(input.entries)),
  resendInvitation: unscoped.users.resendInvitation.handler(({ input }) =>
    resendInvitation(input.id),
  ),
  add: scoped.users.add.handler(({ input }) => addMember(db(), input)),
  allowSignIn: scoped.users.allowSignIn.handler(({ input }) =>
    manageMember(
      db(),
      input.id,
      { self: 'You already sign in', owner: 'Owners always sign in' },
      (target) => allowSignIn(target, input.email),
    ),
  ),
  stopSignIn: scoped.users.stopSignIn.handler(({ input }) =>
    manageMember(
      db(),
      input.id,
      {
        self: 'You cannot stop your own sign-in',
        owner: 'Only an owner can change an owner',
      },
      stopSignIn,
    ),
  ),
  update: scoped.users.update.handler(({ input: { id, ...changes } }) => updateUser(id, changes)),
  setPassword: unscoped.users.setPassword.handler(({ input }) =>
    setUserPassword(input.id, input.password),
  ),
  disable: scoped.users.disable.handler(({ input }) => setUserDisabled(input.id, true)),
  enable: scoped.users.enable.handler(({ input }) => setUserDisabled(input.id, false)),
};
