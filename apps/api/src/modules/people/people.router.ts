import { unscoped } from '~/orpc';
import { searchPeople } from './people.service';
import { invitePerson } from './personInvitations';

export const peopleRouter = {
  search: unscoped.people.search.handler(({ context, input }) =>
    searchPeople(context, input.query),
  ),
  invite: unscoped.people.invite.handler(({ context, input }) => invitePerson(context, input)),
};
