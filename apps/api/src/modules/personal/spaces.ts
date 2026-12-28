import { newId, runAs, type Transaction, users, withOrg, withSystem } from '@erxes/core-db';
import type { People } from '@erxes/extension';
import { eq, sql } from 'drizzle-orm';
import { extensions } from '~/extensions/extensions';
import { fail } from '~/http/errors';
import { inTurn } from '~/lib/inTurn';
import { recordAudit } from '../audit/audit.service';
import { asMember } from '../auth/account.service';
import { invitationInfo, joinWithInvitation } from '../auth/tokens.service';
import { insertOrganization } from '../organizations/organizations.service';
import { attach } from './claimMembers';
import { membershipsOf, ownWorkspaces, workspacesOwnedBy } from './membership';
import { assertPlaceFor, holdPlaces } from './places';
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

interface NewSpace {
  name: string;
  timezone?: string;
}

/** Their places are held (`holdPlaces`), so what is counted here is still so when it is saved. */
const insertSpace = async (tx: Transaction, profile: Profile, { name, timezone }: NewSpace) => {
  await assertPlaceFor(tx, profile.id);

  const created = await insertOrganization(tx, {
    name,
    timezone,
    subdomain: `org-${newId().toLowerCase()}`,
    owner: { email: profile.email, fullName: profile.fullName ?? profile.email },
  });

  await attach(tx, profile.id, created.owner);

  return created;
};

/** Once it is saved: its owner's details, its audit log and the extensions hear of it. */
const settleSpace = async (
  profile: Profile,
  { owner, organization }: Awaited<ReturnType<typeof insertSpace>>,
) => {
  const { id: orgId, name } = organization;

  await seedNewMember(orgId, owner.id, profile);
  await withOrg(orgId, (tx) =>
    runAs(asMember(owner), () =>
      recordAudit(tx, {
        action: 'organization.created',
        targetType: 'organization',
        targetId: orgId,
        targetLabel: name,
      }),
    ),
  );

  await inTurn(extensions(), ({ workspaces }) =>
    workspaces?.created?.({ orgId, name, email: profile.email }),
  );

  return { orgId, name };
};

const assertOpen = () => {
  if (!registrationOpen()) throw fail('NOT_ENABLED', 'New workspaces are not open here');
};

/** A new workspace the person owns. */
export const createSpace = async (person: Person, input: NewSpace) => {
  assertOpen();

  const profile = await profileOf(person);

  const created = await withSystem('new workspace', async (tx) => {
    await holdPlaces(tx, profile.id);

    return insertSpace(tx, profile, input);
  });

  const { orgId } = await settleSpace(profile, created);

  return { orgId };
};

/** Null when they own one already; of two calls at once, the second sees what the first made. */
const createFirstSpace = async (accountId: string, input: NewSpace) => {
  assertOpen();

  const profile = await profileOf({ accountId });

  const created = await withSystem('first workspace', async (tx) => {
    await holdPlaces(tx, accountId);

    const { ownedWorkspaces } = await ownWorkspaces(tx, accountId);

    if (ownedWorkspaces) return null;

    const first = await insertSpace(tx, profile, input);

    // Whoever asked for it sends them where they were going: no welcome steps in between.
    await tx
      .update(users)
      .set({ onboardedAt: sql`now()` })
      .where(eq(users.id, first.owner.id));

    return first;
  });

  return created && settleSpace(profile, created);
};

/** The workspace this person owns, the first by name; a new one when they own none. */
export const ensureOwnWorkspace: People['ensureOwnWorkspace'] = async (accountId, input) => {
  const owned = async () => (await workspacesOwnedBy(accountId))[0];

  const workspace =
    (await owned()) ?? (await createFirstSpace(accountId, input)) ?? (await owned());

  if (!workspace) throw fail('WORKSPACE_CHANGED', 'Their workspace went away meanwhile');

  return workspace;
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
