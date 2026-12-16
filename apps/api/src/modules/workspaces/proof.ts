import {
  organizations,
  runAs,
  type Transaction,
  userIdentities,
  users,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import { and, eq, sql } from 'drizzle-orm';
import { fail } from '~/http/errors';
import { verifyPassword } from '~/lib/crypto';
import { recordAudit } from '~/modules/audit/audit.service';
import { asMember } from '~/modules/auth/account.service';
import {
  assertNotLockedOut,
  completeTwoFactor,
  twoFactorChallenge,
} from '~/modules/auth/twoFactor.service';
import { notDeleted } from '~/modules/organizations/live';
import type { HomeSession } from './links';

/** A member whose control was just proved: what linking records and audits. */
export type ProvedMember = Pick<
  typeof users.$inferSelect,
  'id' | 'sessionVersion' | 'orgId' | 'role' | 'email'
>;

/** Signs in through a company directory (a sign-in provider): its password isn't core's to check. */
const throughDirectory = sql<boolean>`exists (select 1 from ${userIdentities} where ${userIdentities.userId} = ${users.id})`;

const memberColumns = {
  id: users.id,
  sessionVersion: users.sessionVersion,
  orgId: users.orgId,
  role: users.role,
  email: users.email,
  status: users.status,
  passwordHash: users.passwordHash,
  totpEnabledAt: users.totpEnabledAt,
  directory: throughDirectory,
};

/** A wrong password or code counts toward the member's sign-in lockout, in their audit log. */
const recordFailure = (member: ProvedMember, reason: string) =>
  withOrg(member.orgId, (tx) =>
    runAs(asMember(member), () =>
      recordAudit(tx, {
        action: 'auth.sign_in_failed',
        targetType: 'user',
        targetId: member.id,
        targetLabel: member.email,
        metadata: { reason, during: 'workspace link' },
      }),
    ),
  );

const directoryRefusal = () =>
  fail('SIGN_IN_UNAVAILABLE', 'A member who signs in through a company directory cannot be linked');

/** The session's own member proves it is them now: their current password. */
export const proveHome = async (home: HomeSession, password: string): Promise<ProvedMember> => {
  await assertNotLockedOut(home.orgId, home.userId);

  const [member] = await withOrg(home.orgId, (tx) =>
    tx.select(memberColumns).from(users).where(eq(users.id, home.userId)).limit(1),
  );

  if (!member) throw fail('UNAUTHORIZED', 'Sign in to continue');

  if (!(await verifyPassword(password, member.passwordHash))) {
    await recordFailure(member, 'wrong current password');

    throw fail('WRONG_PASSWORD', 'The current password is not right');
  }

  if (member.directory) throw directoryRefusal();

  return member;
};

/** Signs in to erxes with this email: not erxes support, an AI employee or a bot. */
const signsInAs = (email: string) =>
  and(
    sql`lower(${users.email}) = ${email}`,
    eq(users.canSignIn, true),
    eq(users.isSupport, false),
    eq(users.kind, 'member'),
    notDeleted,
  );

/**
 * The member with this email in another organisation: the one named, else the only one. Before
 * the organisation is known, a narrow lookup by email across organisations.
 */
const findOther = async (home: HomeSession | null, email: string, organizationId?: string) => {
  if (home && organizationId === home.orgId) return undefined;

  const lookup = (tx: Transaction) =>
    tx
      .select(memberColumns)
      .from(users)
      .innerJoin(organizations, eq(organizations.id, users.orgId))
      .where(signsInAs(email))
      .limit(3);

  const rows = organizationId
    ? await withOrg(organizationId, lookup)
    : await withSystem('workspace link discovery', lookup);

  const others = rows.filter((row) => row.orgId !== home?.orgId);

  if (others.length > 1) {
    throw fail(
      'ORGANIZATION_REQUIRED',
      'This email belongs to several organisations: choose the organisation',
    );
  }

  return others[0];
};

interface OtherProof {
  email: string;
  password: string;
  organizationId?: string;
  code?: string;
}

/**
 * The other member, proved as a sign-in would: their password, then their authenticator code
 * when they have two-factor sign-in. Every failure but the code's answers the same.
 */
export const proveOther = async (home: HomeSession | null, proof: OtherProof) => {
  const other = await findOther(home, proof.email.trim().toLowerCase(), proof.organizationId);

  if (other) await assertNotLockedOut(other.orgId, other.id);

  const valid = await verifyPassword(proof.password, other?.passwordHash ?? null);

  if (!other || !valid || other.status !== 'active') {
    if (other) await recordFailure(other, valid ? `account ${other.status}` : 'wrong password');

    throw fail('INVALID_CREDENTIALS', 'Wrong email or password');
  }

  if (other.directory) throw directoryRefusal();

  if (!other.totpEnabledAt) return { member: other, proof: 'password' as const };

  if (!proof.code) {
    throw fail('TWO_FACTOR_REQUIRED', 'Enter the authenticator code of the other account');
  }

  // A sign-in's second step: each code works once, and failures count toward the lockout.
  await completeTwoFactor({
    challenge: await twoFactorChallenge(other.orgId, other.id),
    code: proof.code,
  });

  return { member: other, proof: 'password_code' as const };
};
