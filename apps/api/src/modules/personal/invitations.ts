import {
  accountLinks,
  authTokens,
  organizations,
  runAs,
  users,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { fail } from '~/http/errors';
import { lockOrganization } from '~/lib/locks';
import { recordAudit } from '../audit/audit.service';
import { asMember } from '../auth/account.service';
import { releaseMember } from '../profile/accountMembers';
import { otherActiveOwners } from '../users/userRows';
import { accountIdOf, lockLinks } from '../workspaces/links';
import { attach, changeGrant, identity, seedNewMember } from './memberships';
import { accessible, type personOf } from './session';

type Person = ReturnType<typeof personOf>;

/** Lists active, unexpired workspace invitations addressed to the signed-in person's email. */
export const listPendingInvitations = async (person: Person) => {
  const email = person.email.trim().toLowerCase();

  const rows = await withSystem('pending personal invitations', (tx) =>
    tx
      .select({
        orgId: organizations.id,
        organization: organizations.name,
        role: users.role,
        invitedBy: users.invitedBy,
        expiresAt: authTokens.expiresAt,
      })
      .from(users)
      .innerJoin(
        organizations,
        and(eq(organizations.id, users.orgId), isNull(organizations.deletedAt)),
      )
      .innerJoin(
        authTokens,
        and(
          eq(authTokens.orgId, users.orgId),
          eq(authTokens.userId, users.id),
          eq(authTokens.purpose, 'invite'),
          isNull(authTokens.usedAt),
          gt(authTokens.expiresAt, sql`now()`),
        ),
      )
      .where(
        and(
          eq(users.status, 'invited'),
          eq(users.canSignIn, true),
          sql`lower(${users.email}) = ${email}`,
        ),
      )
      .orderBy(desc(authTokens.expiresAt)),
  );

  const unique = new Map<string, (typeof rows)[number]>();

  for (const row of rows) {
    if (!unique.has(row.orgId)) unique.set(row.orgId, row);
  }

  return Promise.all(
    [...unique.values()].map(async (row) => {
      const inviterId = row.invitedBy;

      const [inviter] = inviterId
        ? await withOrg(row.orgId, (tx) =>
            tx
              .select({ fullName: users.fullName, email: users.email })
              .from(users)
              .where(eq(users.id, inviterId))
              .limit(1),
          )
        : [];

      return {
        orgId: row.orgId,
        organization: row.organization,
        role: row.role,
        inviter: inviter?.fullName || inviter?.email || null,
        expiresAt: row.expiresAt,
      };
    }),
  );
};

/** Accepts a pending workspace invitation directly from Profile and attaches the membership. */
export const acceptPendingInvitation = async (person: Person, orgId: string) => {
  const spaces = await accessible(person);

  if (spaces.some((space) => space.orgId === orgId)) {
    throw fail('ALREADY_LINKED', 'You already belong to this workspace');
  }

  const profile = await identity(person);
  const email = person.email.trim().toLowerCase();

  const joined = await withOrg(orgId, async (tx) => {
    const [invited] = await tx
      .select({ id: users.id, email: users.email })
      .from(users)
      .where(
        and(
          eq(users.status, 'invited'),
          eq(users.canSignIn, true),
          sql`lower(${users.email}) = ${email}`,
        ),
      )
      .for('update')
      .limit(1);

    if (!invited) throw fail('NOT_FOUND', 'Invitation is no longer available');

    const [token] = await tx
      .select({ id: authTokens.id })
      .from(authTokens)
      .where(
        and(
          eq(authTokens.userId, invited.id),
          eq(authTokens.purpose, 'invite'),
          isNull(authTokens.usedAt),
          gt(authTokens.expiresAt, sql`now()`),
        ),
      )
      .limit(1);

    if (!token) throw fail('NOT_FOUND', 'Invitation has expired');

    await tx
      .update(authTokens)
      .set({ usedAt: sql`now()` })
      .where(
        and(
          eq(authTokens.userId, invited.id),
          eq(authTokens.purpose, 'invite'),
          isNull(authTokens.usedAt),
        ),
      );

    const [member] = await tx
      .update(users)
      .set({
        passwordHash: null,
        status: 'active',
        sessionVersion: sql`${users.sessionVersion} + 1`,
        updatedAt: sql`now()`,
      })
      .where(and(eq(users.id, invited.id), eq(users.status, 'invited')))
      .returning({
        orgId: users.orgId,
        id: users.id,
        role: users.role,
        email: users.email,
        sessionVersion: users.sessionVersion,
      });

    if (!member) throw fail('NOT_FOUND', 'Invitation is no longer available');

    await runAs(asMember(member), () =>
      recordAudit(tx, {
        action: 'user.joined',
        targetType: 'user',
        targetId: member.id,
        targetLabel: member.email,
      }),
    );

    return member;
  });

  await attach(person, joined);
  await seedNewMember(joined.orgId, joined.id, profile);

  return { orgId };
};

/** Declines and cancels a pending workspace invitation addressed to this person. */
export const declinePendingInvitation = async (person: Person, orgId: string) => {
  const email = person.email.trim().toLowerCase();

  await withOrg(orgId, async (tx) => {
    const [invited] = await tx
      .select({ id: users.id, role: users.role, email: users.email })
      .from(users)
      .where(
        and(
          eq(users.status, 'invited'),
          eq(users.canSignIn, true),
          sql`lower(${users.email}) = ${email}`,
        ),
      )
      .for('update')
      .limit(1);

    if (!invited) throw fail('NOT_FOUND', 'Invitation is no longer available');

    await tx
      .update(authTokens)
      .set({ usedAt: sql`now()` })
      .where(
        and(
          eq(authTokens.userId, invited.id),
          eq(authTokens.purpose, 'invite'),
          isNull(authTokens.usedAt),
        ),
      );

    await tx
      .update(users)
      .set({
        status: 'disabled',
        canSignIn: false,
        sessionVersion: sql`${users.sessionVersion} + 1`,
        updatedAt: sql`now()`,
      })
      .where(eq(users.id, invited.id));

    await runAs(asMember(invited), () =>
      recordAudit(tx, {
        action: 'user.invitation_declined',
        targetType: 'user',
        targetId: invited.id,
        targetLabel: invited.email,
      }),
    );
  });
};

const detachLegacyLink = (home: NonNullable<Person['home']>, orgId: string, userId: string) =>
  withSystem('leave linked workspace', async (tx) => {
    await lockLinks(tx);
    const linkGroup = await accountIdOf(home);

    await withOrg(orgId, (orgTx) =>
      orgTx.delete(accountLinks).where(eq(accountLinks.userId, userId)),
    );

    if (orgId !== home.orgId) {
      await releaseMember(tx, { orgId, userId }, home);
    }

    if (linkGroup) {
      const [left] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(accountLinks)
        .where(eq(accountLinks.accountId, linkGroup));

      if ((left?.count ?? 0) < 2) {
        await tx.delete(accountLinks).where(eq(accountLinks.accountId, linkGroup));
      }
    }
  });

/**
 * Self-service workspace departure: deactivates the person's own membership in `orgId`
 * and removes it from their account. Refuses with `LAST_OWNER` if they are the sole active owner.
 */
export const leaveWorkspace = async (person: Person, orgId: string) => {
  const target = (await accessible(person)).find((space) => space.orgId === orgId);

  if (!target) throw fail('NOT_FOUND', 'Membership unavailable');

  await withOrg(orgId, async (tx) => {
    await lockOrganization(tx);

    const [member] = await tx
      .select({
        id: users.id,
        role: users.role,
        email: users.email,
        status: users.status,
      })
      .from(users)
      .where(eq(users.id, target.userId))
      .limit(1);

    if (!member || member.status !== 'active') {
      throw fail('NOT_FOUND', 'Membership unavailable');
    }

    if (member.role === 'owner' && (await otherActiveOwners(tx, member.id)) === 0) {
      throw fail(
        'LAST_OWNER',
        'Transfer ownership to another active owner before leaving this workspace',
      );
    }

    await tx
      .update(users)
      .set({
        status: 'disabled',
        sessionVersion: sql`${users.sessionVersion} + 1`,
        updatedAt: sql`now()`,
      })
      .where(eq(users.id, member.id));

    await runAs(asMember(member), () =>
      recordAudit(tx, {
        action: 'user.left',
        targetType: 'user',
        targetId: member.id,
        targetLabel: member.email,
      }),
    );
  });

  if (!person.home) {
    await changeGrant(person, orgId);

    return { endedHomeSession: false };
  }

  await detachLegacyLink(person.home, orgId, target.userId);

  return { endedHomeSession: orgId === person.home.orgId };
};
