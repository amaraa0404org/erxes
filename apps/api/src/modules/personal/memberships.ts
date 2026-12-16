import type { coreContract, ProfileChange } from '@erxes/core-contract';
import {
  accountLogins,
  accounts,
  newId,
  runAs,
  users,
  withAccount,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import type { InferContractRouterInputs } from '@orpc/contract';
import { and, eq, sql } from 'drizzle-orm';
import { fail } from '~/http/errors';
import { randomToken } from '~/lib/crypto';
import { recordAudit } from '../audit/audit.service';
import { asMember } from '../auth/account.service';
import { acceptInvitation } from '../auth/tokens.service';
import { insertOrganization } from '../organizations/organizations.service';
import {
  ensureRemovable,
  linkWorkspace,
  saveLink,
  unlinkWorkspace,
} from '../workspaces/link.service';
import { type ProvedMember, proveOther } from '../workspaces/proof';
import { updateProfile } from '../profile/profile.service';
import { proveLogin } from './login';
import { accessible, type personOf, registrationOpen, readLogin } from './session';

type Person = ReturnType<typeof personOf>;

type Inputs = InferContractRouterInputs<typeof coreContract>['personal'];

export const identity = async (person: Person) => {
  const organizations = await accessible(person);

  const [profile] = await withAccount(person.accountId, (tx) =>
    tx.select().from(accounts).limit(1),
  );

  if (!profile) throw fail('UNAUTHORIZED', 'Sign in again');

  return {
    ...profile,
    email: person.email,
    independent: !person.home,
    twoFactor:
      !person.home && (await readLogin(person.accountId, person.version)).factor?.lastStep != null,
    canCreate: registrationOpen(),
    organizations,
  };
};

const applyDelivery = (
  orgId: string,
  userId: string,
  input: Pick<ProfileChange, 'notifyByEmail' | 'notifyInBrowser'>,
) => {
  const delivery = JSON.stringify({ email: input.notifyByEmail, browser: input.notifyInBrowser });

  return withOrg(orgId, (tx) =>
    tx
      .update(users)
      .set({
        notificationSettings: sql`coalesce(${users.notificationSettings},'{}'::jsonb) || ${delivery}::jsonb`,
      })
      .where(and(eq(users.id, userId), eq(users.status, 'active'))),
  );
};

const syncDelivery = async (person: Person, input: ProfileChange) => {
  if (input.notifyByEmail === undefined && input.notifyInBrowser === undefined) return;
  const spaces = await accessible(person);
  await Promise.all(spaces.map((space) => applyDelivery(space.orgId, space.userId, input)));
};

export const updateIdentity = async (person: Person, input: ProfileChange) => {
  await syncDelivery(person, input);

  if (person.home) return updateProfile(person.home, input);
  const { appearance, ...fields } = input;

  return withAccount(person.accountId, (tx) =>
    tx
      .update(accounts)
      .set({
        ...fields,
        appearance:
          appearance && sql`${accounts.appearance} || ${JSON.stringify(appearance)}::jsonb`,
        updatedAt: sql`now()`,
      })
      .where(eq(accounts.id, person.accountId)),
  );
};

const changeGrant = async (person: Person, orgId: string, member?: ProvedMember) =>
  withAccount(person.accountId, async (tx) => {
    const [login] = await tx
      .select()
      .from(accountLogins)
      .where(eq(accountLogins.sessionVersion, person.version))
      .for('update');

    if (!login) throw fail('UNAUTHORIZED', 'Sign in again');
    const existing = login.grants.find((g) => g.orgId === orgId);

    if (member && existing && existing.userId !== member.id)
      throw fail('ALREADY_LINKED', 'Remove your current membership before linking another.');
    const grants = login.grants.filter((g) => g.orgId !== orgId);

    if (member) {
      if (grants.length >= 100)
        throw fail('NOT_ALLOWED', 'Remove a workspace before adding another');
      grants.push({ orgId, userId: member.id, version: member.sessionVersion });
    }

    await tx
      .update(accountLogins)
      .set({ grants, updatedAt: sql`now()` })
      .where(eq(accountLogins.accountId, person.accountId));
  });

const readMember = async (orgId: string, userId: string) => {
  const [row] = await withOrg(orgId, (tx) =>
    tx
      .select({
        orgId: users.orgId,
        id: users.id,
        role: users.role,
        email: users.email,
        sessionVersion: users.sessionVersion,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1),
  );

  if (!row) throw fail('NOT_FOUND', 'Membership unavailable');

  return row;
};

const attach = async (person: Person, member: ProvedMember) => {
  if (!person.home) return changeGrant(person, member.orgId, member);
  const mine = await readMember(person.home.orgId, person.home.userId);

  if (mine.sessionVersion !== person.version) throw fail('UNAUTHORIZED', 'Sign in again');

  return saveLink(mine, member, 'password');
};

export const createSpace = async (person: Person, name: string) => {
  if (!registrationOpen()) throw fail('NOT_ENABLED', 'Workspace creation is disabled');
  const profile = await identity(person);

  return withSystem('new personal workspace', async (tx) => {
    const { owner, organization } = await insertOrganization(tx, {
      name,
      subdomain: 'org-' + newId().toLowerCase(),
      owner: { email: person.email, fullName: profile.fullName ?? person.email },
    });

    await attach(person, owner);
    await applyDelivery(owner.orgId, owner.id, profile);
    await withOrg(organization.id, (own) =>
      runAs(asMember(owner), () =>
        recordAudit(own, {
          action: 'organization.created',
          targetType: 'organization',
          targetId: organization.id,
          targetLabel: name,
        }),
      ),
    );

    return { orgId: organization.id };
  });
};

export const joinInvitation = (person: Person, token: string) =>
  withSystem('join from profile', async () => {
    const profile = await identity(person);
    const joined = await acceptInvitation({ token, password: randomToken(32) }, person.email);
    await attach(person, await readMember(joined.orgId, joined.userId));
    await applyDelivery(joined.orgId, joined.userId, profile);

    return { orgId: joined.orgId };
  });

export const connectMembership = async (person: Person, input: Inputs['link']) => {
  const profile = await identity(person);

  if (person.home) {
    const linked = await linkWorkspace(person.home, input);
    await applyDelivery(linked.orgId, linked.id, profile);

    return;
  }

  await proveLogin(person, input.currentPassword);
  const { member } = await proveOther(null, input);
  await attach(person, member);
  await applyDelivery(member.orgId, member.id, profile);
};

export const removeMembership = async (person: Person, orgId: string) => {
  if (person.home) return unlinkWorkspace(person.home, orgId);
  const target = (await accessible(person)).find((space) => space.orgId === orgId);

  if (!target) throw fail('NOT_FOUND', 'Membership unavailable');
  await ensureRemovable(orgId, target.userId);

  return changeGrant(person, orgId);
};
