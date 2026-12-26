import { accounts, newId, runAs, users, withOrg, withSystem } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { extensions } from '~/extensions/extensions';
import { fail } from '~/http/errors';
import { inTurn } from '~/lib/inTurn';
import { recordAudit } from '../audit/audit.service';
import { asMember } from '../auth/account.service';
import { invitationInfo, joinWithInvitation } from '../auth/tokens.service';
import { insertOrganization } from '../organizations/organizations.service';
import { attach, membershipsOf, ownWorkspaces } from './membership';
import { profileOf } from './profile';
import { type Person, registrationOpen } from './session';
import { applyPatchToMember } from './syncProfile';

type Profile = Awaited<ReturnType<typeof profileOf>>;

/** The person's own details on their new member in a workspace. */
const seedNewMember = (orgId: string, userId: string, profile: Profile) =>
  applyPatchToMember(orgId, userId, {
    username: profile.username ?? undefined,
    fullName: profile.fullName,
    firstName: profile.firstName,
    lastName: profile.lastName,
    avatarUrl: profile.avatarUrl,
    phone: profile.phone,
    description: profile.description,
    links: profile.links,
    notifyByEmail: profile.notifyByEmail,
    notifyInBrowser: profile.notifyInBrowser,
    notificationGroups: profile.notificationGroups,
  });

/** A new workspace the person owns. */
export const createSpace = async (person: Person, name: string) => {
  if (!registrationOpen()) throw fail('NOT_ENABLED', 'New workspaces are not open here');

  const profile = await profileOf(person);

  const { owner, organization } = await withSystem('new workspace', async (tx) => {
    // Two new workspaces at once are counted one after the other.
    await tx
      .select({ id: accounts.id })
      .from(accounts)
      .where(eq(accounts.id, person.accountId))
      .for('no key update');

    const { ownedWorkspaces, workspaceLimit } = await ownWorkspaces(tx, person.accountId);

    if (ownedWorkspaces >= workspaceLimit) {
      throw fail('LIMIT_EXCEEDED', `You can own up to ${workspaceLimit} workspaces`);
    }

    const created = await insertOrganization(tx, {
      name,
      subdomain: `org-${newId().toLowerCase()}`,
      owner: { email: person.email, fullName: profile.fullName ?? person.email },
    });

    await attach(tx, person.accountId, created.owner);

    return created;
  });

  await seedNewMember(owner.orgId, owner.id, profile);
  await withOrg(organization.id, (tx) =>
    runAs(asMember(owner), () =>
      recordAudit(tx, {
        action: 'organization.created',
        targetType: 'organization',
        targetId: organization.id,
        targetLabel: name,
      }),
    ),
  );

  await inTurn(extensions(), ({ workspaces }) =>
    workspaces?.created?.({ orgId: organization.id, name, email: person.email }),
  );

  return { orgId: organization.id };
};

/** The member who just joined is the person's from now on, with their details. */
export const settleIn = async (person: Person, orgId: string, userId: string) => {
  const [member] = await withOrg(orgId, (tx) =>
    tx
      .select({ orgId: users.orgId, id: users.id, sessionVersion: users.sessionVersion })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1),
  );

  if (!member) throw fail('NOT_FOUND', 'Membership unavailable');

  const profile = await profileOf(person);

  await withSystem('join a workspace', (tx) => attach(tx, person.accountId, member));
  await seedNewMember(orgId, userId, profile);

  return { orgId };
};

/** One person is one member of a workspace, whichever email they joined with. */
export const assertNotMember = async (person: Person, orgId: string) => {
  if ((await membershipsOf(person.accountId, orgId)).length) {
    throw fail('TAKEN', 'You already belong to this workspace', { field: 'organization' });
  }
};

/** Accepts an invitation link: only for the email it was sent to. */
export const joinInvitation = async (person: Person, token: string) => {
  const { email, orgId } = await invitationInfo(token);

  if (email.toLowerCase() !== person.email) {
    throw fail(
      'NOT_ALLOWED',
      `This invitation is for ${email}, and you are signed in as ${person.email}`,
    );
  }

  await assertNotMember(person, orgId);

  const joined = await joinWithInvitation({ token, email: person.email });

  return settleIn(person, joined.orgId, joined.userId);
};
