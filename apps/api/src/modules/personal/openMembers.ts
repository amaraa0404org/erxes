import { accountMembers, entitlements, organizations, readAsSystem, users } from '@erxes/core-db';
import { and, eq, inArray } from 'drizzle-orm';
import { config } from '~/config';
import { inOrder } from '~/lib/sequence';
import { isOpen, standingNow } from '~/modules/plans/standing';
import { isTheirMember, missingSignIn, signsIn } from './membership';
import type { Person } from './session';

/** The members these people are now (`membershipsOf`), closed workspaces' too. */
export const membersOfPeople = async (accountIds: string[]) => {
  if (config.signInServer.home || accountIds.length === 0) return [];

  return readAsSystem('people’s members', (tx) =>
    tx
      .select({
        accountId: accountMembers.accountId,
        orgId: users.orgId,
        userId: users.id,
        standing: standingNow(eq(entitlements.orgId, users.orgId)),
      })
      .from(accountMembers)
      .innerJoin(users, isTheirMember)
      .innerJoin(organizations, eq(organizations.id, users.orgId))
      .where(and(inArray(accountMembers.accountId, accountIds), signsIn)),
  );
};

type Visitor = Pick<Person, 'accountId' | 'email' | 'method'>;

/** By workspace, who each person is in those their session opens now (`openNow`), in their order. */
export const openMembersOf = async (people: Visitor[]) => {
  const rows = await membersOfPeople([...new Set(people.map(({ accountId }) => accountId))]);

  const open = Map.groupBy(
    rows.filter(({ standing }) => isOpen(standing)),
    ({ accountId }) => accountId,
  );

  const members: Record<string, string>[] = [];

  // Person after person: an extension may look up each answer.
  await inOrder(people, async (person) => {
    const theirs = await Promise.all(
      (open.get(person.accountId) ?? []).map(async ({ orgId, userId }) =>
        (await missingSignIn(person, orgId)) === null ? [[orgId, userId] as const] : [],
      ),
    );

    members.push(Object.fromEntries(theirs.flat()));
  });

  return members;
};
