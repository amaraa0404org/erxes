import {
  customers,
  entitlements,
  files,
  organizations,
  pluginInstallations,
  users,
  withOrg,
} from '@erxes/core-db';
import { and, eq, ne, sql } from 'drizzle-orm';
import { fail } from '~/http/errors';
import { workspaceUnavailable } from '~/http/requestedOrg';
import { lastMoment, restoreWorkspace, startWorkspaceDeletion } from '../organizations/deletion';
import { standingNow } from '../plans/standing';
import { otherActiveOwners } from '../users/userRows';
import { requireConfirmed } from './confirm';
import { membershipIn, missingSignIn } from './membership';
import { type Person, registrationOpen } from './session';

/** Counting a million of them would take a second, and "10,000+" says as much. */
const CONTACTS_COUNTED = 10_000;

const noSuchWorkspace = () => fail('NOT_FOUND', 'No such workspace of yours');

/**
 * Their member in a workspace they own; NOT_FOUND for anybody else, whether it exists or not. Like
 * its own door, it asks for the sign-in the workspace wants.
 */
const ownedBy = async (person: Person, orgId: string) => {
  const { accountId } = person;
  const member = await membershipIn(accountId, orgId);

  if (member?.roleKey !== 'owner') throw noSuchWorkspace();

  if (await missingSignIn(person, orgId)) throw workspaceUnavailable();

  return { userId: member.userId, accountId };
};

/** What goes with a workspace, and when: what its owner sees before they delete it. */
export const deletionOf = async (person: Person, orgId: string) => {
  const { userId } = await ownedBy(person, orgId);

  return withOrg(orgId, async (tx) => {
    const windowEnds = await lastMoment();

    const [org] = await tx
      .select({
        orgId: organizations.id,
        name: organizations.name,
        logoUrl: organizations.logoUrl,
        timezone: organizations.timezone,
        deletedAt: organizations.deletedAt,
        standing: standingNow(eq(entitlements.orgId, organizations.id)),
        purgeAt: windowEnds.mapWith(organizations.createdAt),
        people: sql<number>`(
          select count(*)::int from ${users}
          where ${and(ne(users.status, 'disabled'), eq(users.kind, 'member'), eq(users.isSupport, false))}
        )`,
        others: sql<number>`(
          select count(*)::int from ${users}
          where ${and(ne(users.id, userId), eq(users.status, 'active'), eq(users.kind, 'member'), eq(users.isSupport, false))}
        )`,
        contacts: sql<number>`(
          select count(*)::int from (select 1 from ${customers} limit ${CONTACTS_COUNTED + 1}) counted
        )`,
        files: sql<number>`(select count(*)::int from ${files} where ${ne(files.status, 'deleting')})`,
        bytes: sql`(
          select coalesce(sum(${files.size}), 0) from ${files} where ${ne(files.status, 'deleting')}
        )`.mapWith(Number),
        plugins: sql<number>`(select count(*)::int from ${pluginInstallations})`,
      })
      .from(organizations)
      .limit(1);

    if (!org || org.deletedAt) throw noSuchWorkspace();

    const { standing, contacts, bytes, ...shown } = org;

    return {
      ...shown,
      open: standing === 'active',
      alone: org.others === 0,
      onlyOwner: (await otherActiveOwners(tx, userId)) === 0,
      contacts: {
        count: Math.min(contacts, CONTACTS_COUNTED),
        capped: contacts > CONTACTS_COUNTED,
      },
      files: { count: org.files, bytes },
    };
  });
};

/** Whoever can make a workspace can delete one they own, once they proved it is them. */
export const deleteOwnWorkspace = async (
  person: Person,
  { organizationId, name }: { organizationId: string; name: string },
) => {
  if (!registrationOpen()) throw fail('NOT_ENABLED', 'Workspaces are not deleted here');

  const by = await ownedBy(person, organizationId);

  await requireConfirmed(person);

  if (!(await startWorkspaceDeletion(organizationId, { now: false, by, named: name })))
    throw noSuchWorkspace();
};

/** Any of its owners brings it back; it asks for no proof, as it only gives back. */
export const restoreOwnWorkspace = async (person: Person, orgId: string) =>
  restoreWorkspace(orgId, await ownedBy(person, orgId));
