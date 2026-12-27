import type { coreContract } from '@erxes/core-contract';
import type { AUTH_TOKEN_PURPOSES } from '@erxes/core-db/enums';
import type { InferContractRouterInputs } from '@orpc/contract';
import {
  accounts,
  authTokens,
  caller,
  type Db,
  entitlements,
  newId,
  organizations,
  requestOrgId,
  runAs,
  users,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import { and, eq, getTableColumns, gt, inArray, isNull, sql } from 'drizzle-orm';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { recordAudit } from '~/modules/audit/audit.service';
import { appPageLink, sendEmail } from '~/modules/email/email';
import { hashPassword, randomToken, safeEqual, sha256 } from '~/lib/crypto';
import { notDeleted } from '~/modules/organizations/live';
import { requireOpenToPrograms } from '~/modules/plans/programs';
import { memberLabel } from '~/modules/users/userRows';
import { asMember } from './account.service';

const INVITE_DAYS = 7;
export const RESET_MINUTES = 30;

export const invalidLink = () =>
  fail('INVALID_LINK', 'This link is not valid any more: ask for a new one');

/**
 * A new single-use link for each member, in one insert; earlier unused ones
 * for the same purpose stop working. Each member comes back with their `token`.
 */
export const issue = async <T extends { id: string }>(
  tx: Db,
  members: T[],
  purpose: (typeof AUTH_TOKEN_PURPOSES)[number],
) => {
  await tx
    .update(authTokens)
    .set({ usedAt: sql`now()` })
    .where(
      and(
        inArray(
          authTokens.userId,
          members.map((member) => member.id),
        ),
        eq(authTokens.purpose, purpose),
        isNull(authTokens.usedAt),
      ),
    );

  const tokens = members.map((member) => ({ member, id: newId(), secret: randomToken(32) }));

  await tx.insert(authTokens).values(
    tokens.map(({ member, id, secret }) => ({
      id,
      userId: member.id,
      purpose,
      secretHash: sha256(secret),
      expiresAt:
        purpose === 'invite'
          ? sql`now() + make_interval(days => ${INVITE_DAYS})`
          : sql`now() + make_interval(mins => ${RESET_MINUTES})`,
    })),
  );

  return tokens.map(({ member, id, secret }) => ({ ...member, token: `${id}.${secret}` }));
};

/** An invitation doesn't run out while its organisation is closed: it gets the time back. */
const inTime = (purpose: (typeof AUTH_TOKEN_PURPOSES)[number]) =>
  gt(
    authTokens.expiresAt,
    purpose === 'invite' ? sql`coalesce(${entitlements.closedAt}, now())` : sql`now()`,
  );

/**
 * Finds a valid, unused link. The id says where to look (the one lookup
 * before the organisation is known); the secret must match its hash.
 */
export const redeem = async (token: string, purpose: (typeof AUTH_TOKEN_PURPOSES)[number]) => {
  const [id, secret] = token.split('.');

  if (!id || !secret) throw invalidLink();

  const [row] = await withSystem('auth link lookup', (tx) =>
    tx
      .select(getTableColumns(authTokens))
      .from(authTokens)
      .innerJoin(organizations, and(eq(organizations.id, authTokens.orgId), notDeleted))
      .leftJoin(entitlements, eq(entitlements.orgId, authTokens.orgId))
      .where(
        and(
          eq(authTokens.id, id),
          eq(authTokens.purpose, purpose),
          isNull(authTokens.usedAt),
          inTime(purpose),
        ),
      )
      .limit(1),
  );

  if (!row || !safeEqual(row.secretHash, sha256(secret))) throw invalidLink();

  return row;
};

/** The emails that invite these members, each with a new link of its own. */
export const invitationEmails = async (tx: Db, invited: { id: string; email: string }[]) => {
  const issued = await issue(tx, invited, 'invite');

  const [org] = await tx.select({ name: organizations.name }).from(organizations).limit(1);

  const [inviter] = await tx
    .select({ name: users.fullName, email: users.email })
    .from(users)
    .where(eq(users.id, caller('user').userId))
    .limit(1);

  const app = await appPageLink(tx, '');

  return issued.map((user) => ({
    to: user.email,
    template: 'invitation' as const,
    data: {
      organization: org?.name ?? 'erxes',
      inviter: inviter?.name || inviter?.email || 'A teammate',
      link: `${app}/accept-invitation?token=${encodeURIComponent(user.token)}`,
      days: INVITE_DAYS,
    },
  }));
};

/** Called when members are invited without a password: their invitation emails, sent at once. */
export const sendInvitations = async (tx: Db, invited: { id: string; email: string }[]) => {
  if (!invited.length) return;

  await sendEmail(tx, requestOrgId(), await invitationEmails(tx, invited), { source: 'account' });
};

export const recordInvitationSent = (tx: Db, user: typeof users.$inferSelect) =>
  recordAudit(tx, {
    action: 'user.invitation_sent',
    targetType: 'user',
    targetId: user.id,
    targetLabel: memberLabel(user),
  });

export const resendByEmail = async (tx: Db, user: typeof users.$inferSelect) => {
  if (user.status !== 'invited' || !user.email) {
    throw fail('NOT_INVITED', 'This member has already joined');
  }

  await sendInvitations(tx, [{ id: user.id, email: user.email }]);
  await recordInvitationSent(tx, user);

  return { ok: true as const };
};

const emailOfAccount = async (accountId: string) => {
  const [account] = await withSystem('the email of an invited person', (tx) =>
    tx.select({ email: accounts.email }).from(accounts).where(eq(accounts.id, accountId)).limit(1),
  );

  return account?.email;
};

/** An invitation's link, while its organisation is open: nobody joins a closed one. */
const invitationOf = async (token: string) => {
  const row = await redeem(token, 'invite');

  await requireOpenToPrograms(row.orgId);

  return row;
};

/** What the page an invitation link opens shows: only its holder, the invited person, asks. */
export const invitationInfo = async (token: string) => {
  const row = await invitationOf(token);

  const { accountId, ...invitation } = await withOrg(row.orgId, async (tx) => {
    const [user] = await tx
      .select({
        email: users.email,
        accountId: users.invitedAccountId,
        invitedBy: users.invitedBy,
      })
      .from(users)
      .where(eq(users.id, row.userId))
      .limit(1);

    const [org] = await tx.select({ name: organizations.name }).from(organizations).limit(1);

    const [inviter] = user?.invitedBy
      ? await tx
          .select({ name: users.fullName, email: users.email })
          .from(users)
          .where(eq(users.id, user.invitedBy))
          .limit(1)
      : [];

    if (!user || !org) throw invalidLink();

    return {
      orgId: row.orgId,
      organization: org.name,
      email: user.email,
      accountId: user.accountId,
      inviter: inviter?.name || inviter?.email || null,
    };
  });

  const email = invitation.email ?? (accountId && (await emailOfAccount(accountId)));

  if (!email) throw invalidLink();

  return { ...invitation, email };
};

/** An invited member becomes active, and their other invitation links stop working. */
export const activateInvited = async (
  tx: Db,
  userId: string,
  changes: Partial<typeof users.$inferInsert> = {},
) => {
  const [member] = await tx
    .update(users)
    .set({
      ...changes,
      invitedAccountId: null,
      invitationDeclines: 0,
      status: 'active',
      sessionVersion: sql`${users.sessionVersion} + 1`,
      updatedAt: sql`now()`,
    })
    .where(and(eq(users.id, userId), eq(users.status, 'invited')))
    .returning();

  if (!member) return null;

  await tx
    .update(authTokens)
    .set({ usedAt: sql`now()` })
    .where(
      and(
        eq(authTokens.userId, userId),
        eq(authTokens.purpose, 'invite'),
        isNull(authTokens.usedAt),
      ),
    );
  await runAs(asMember(member), () =>
    recordAudit(tx, {
      action: 'user.joined',
      targetType: 'user',
      targetId: member.id,
      targetLabel: member.email,
    }),
  );

  return member;
};

interface Joining {
  token: string;
  /** Null for a person whose own account signs them in (CORE_MULTI_ORG). */
  passwordHash?: string | null;
  /** The email of the account that joins; a member invited by their account gets it only now. */
  email?: string;
  firstName?: string;
  lastName?: string;
}

/** Joins with an invitation link: the member becomes active and the link is used up. */
export const joinWithInvitation = async (input: Joining) => {
  const row = await invitationOf(input.token);
  const fullName = [input.firstName, input.lastName].filter(Boolean).join(' ') || undefined;

  await withOrg(row.orgId, async (tx) => {
    const [used] = await tx
      .update(authTokens)
      .set({ usedAt: sql`now()` })
      .where(and(eq(authTokens.id, row.id), isNull(authTokens.usedAt)))
      .returning({ id: authTokens.id });

    if (!used) throw invalidLink();

    const joined = await activateInvited(tx, row.userId, {
      passwordHash: input.passwordHash ?? null,
      email: input.email,
      ...(input.firstName ? { firstName: input.firstName } : {}),
      ...(input.lastName ? { lastName: input.lastName } : {}),
      ...(fullName ? { fullName } : {}),
    });

    if (!joined) throw invalidLink();
  });

  return { orgId: row.orgId, userId: row.userId };
};

/** Accepts an invitation on a server where members have their own password (one organisation). */
export const acceptInvitation = async (
  input: InferContractRouterInputs<typeof coreContract>['auth']['acceptInvitation'],
) => {
  if (config.auth.multiOrg) {
    throw fail('NOT_ENABLED', 'Sign in as yourself, then accept the invitation (personal.join)');
  }

  const { password, ...rest } = input;

  return joinWithInvitation({ ...rest, passwordHash: await hashPassword(password) });
};
