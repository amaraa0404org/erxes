import { accountLinks, db, newId, runAs, users, withOrg, withSystem } from '@erxes/core-db';
import type { coreContract } from '@erxes/core-contract';
import type { ACCOUNT_LINK_PROOFS } from '@erxes/core-db/enums';
import type { InferContractRouterInputs } from '@orpc/contract';
import { and, eq, sql } from 'drizzle-orm';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { inOrder } from '~/lib/sequence';
import { recordAudit } from '~/modules/audit/audit.service';
import { asMember } from '~/modules/auth/account.service';
import { releaseMember } from '~/modules/profile/accountMembers';
import { accountIdOf, type HomeSession, lockLinks } from './links';
import { proveHome, type ProvedMember, proveOther } from './proof';

const assertEnabled = () => {
  if (!config.auth.multiOrg) {
    throw fail('NOT_ENABLED', 'Linking organisations is off on this server (CORE_MULTI_ORG)');
  }
};

/** Each member's audit log records the change, naming the other organisation. */
const recordBoth = (action: string, pair: [ProvedMember, ProvedMember]) =>
  inOrder(pair, (member, index) =>
    withOrg(member.orgId, (tx) =>
      runAs(asMember(member), () =>
        recordAudit(tx, {
          action,
          targetType: 'user',
          targetId: member.id,
          targetLabel: member.email,
          metadata: { organizationId: pair[1 - index]?.orgId },
        }),
      ),
    ),
  );

/** The member's link row at their current session version (a later sign-out everywhere ends it). */
const linkRow = (
  member: ProvedMember,
  accountId: string,
  proof: (typeof ACCOUNT_LINK_PROOFS)[number],
) => ({
  orgId: member.orgId,
  userId: member.id,
  accountId,
  proof,
  sessionVersion: member.sessionVersion,
});

/**
 * Records that one person controls both members. The other member joins the home member's
 * account (a new one when the home member has none), and linking again renews both rows. A
 * member already in another account is refused: proving it doesn't prove the members linked to
 * it. An account keeps one member per organisation.
 */
export const saveLink = (
  home: ProvedMember,
  other: ProvedMember,
  proof: (typeof ACCOUNT_LINK_PROOFS)[number],
) =>
  withSystem('workspace link', async (tx) => {
    await lockLinks(tx);

    const mine = await accountIdOf({ orgId: home.orgId, userId: home.id });
    const theirs = await accountIdOf({ orgId: other.orgId, userId: other.id });
    const accountId = mine ?? newId();

    const members = await tx
      .select({ orgId: accountLinks.orgId, userId: accountLinks.userId })
      .from(accountLinks)
      .where(eq(accountLinks.accountId, accountId));

    // Someone else's member in the other member's organisation is already in this account.
    const taken = members.some((row) => row.orgId === other.orgId && row.userId !== other.id);

    if ((theirs && theirs !== mine) || taken) {
      throw fail('ALREADY_LINKED', 'That member is linked to other members: unlink them first');
    }

    await tx
      .insert(accountLinks)
      .values([linkRow(home, accountId, 'password'), linkRow(other, accountId, proof)])
      .onConflictDoUpdate({
        target: [accountLinks.orgId, accountLinks.userId],
        set: {
          // A stale row may belong to a group this member no longer controls.
          accountId: sql`excluded.account_id`,
          sessionVersion: sql`excluded.session_version`,
          proof: sql`excluded.proof`,
        },
      });

    await recordBoth('auth.workspace_linked', [home, other]);
  });

type LinkInput = InferContractRouterInputs<typeof coreContract>['workspaces']['link'];

/** Links the session's member to another organisation's, once both are proved. */
export const linkWorkspace = async (home: HomeSession, input: LinkInput) => {
  assertEnabled();

  const member = await proveHome(home, input.currentPassword);
  const other = await proveOther(home, input);

  await saveLink(member, other.member, other.proof);

  return other.member;
};

/** A member as their audit entry names them. */
const auditedMember = async (orgId: string, userId: string) => {
  const [member] = await withOrg(orgId, (tx) =>
    tx
      .select({
        id: users.id,
        orgId: users.orgId,
        role: users.role,
        email: users.email,
        sessionVersion: users.sessionVersion,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1),
  );

  return member;
};

/** A new workspace owner has no separate password to sign back in with. */
export const ensureRemovable = async (orgId: string, userId: string) => {
  const [member] = await withOrg(orgId, (tx) =>
    tx
      .select({
        role: users.role,
        hasPassword: sql<boolean>`${users.passwordHash} is not null`,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1),
  );

  if (member?.role === 'owner' && !member.hasPassword)
    throw fail('NOT_ALLOWED', 'Transfer ownership before removing this workspace.');
};

/** The account's member in `orgId` (not the home organisation). */
const linkedIn = async (accountId: string | undefined, orgId: string) => {
  if (!accountId) return undefined;

  const [link] = await withOrg(orgId, (tx) =>
    tx
      .select({ userId: accountLinks.userId })
      .from(accountLinks)
      .where(eq(accountLinks.accountId, accountId))
      .limit(1),
  );

  return link;
};

/**
 * Ends the link to one organisation: its member leaves the account, and an account left with one
 * member is removed with it.
 */
export const unlinkWorkspace = async (home: HomeSession, organizationId: string) => {
  assertEnabled();

  await withSystem('workspace unlink', async (tx) => {
    await lockLinks(tx);

    const accountId = await accountIdOf(home);

    const link =
      organizationId === home.orgId ? undefined : await linkedIn(accountId, organizationId);

    if (!accountId || !link) throw fail('NOT_FOUND', 'This organisation is not linked');

    await ensureRemovable(organizationId, link.userId);
    await withOrg(organizationId, (orgTx) =>
      orgTx.delete(accountLinks).where(eq(accountLinks.userId, link.userId)),
    );

    // Personal profiles shared across the link stop at once; each keeps its own data.
    await releaseMember(tx, { orgId: organizationId, userId: link.userId }, home);

    const [left] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(accountLinks)
      .where(eq(accountLinks.accountId, accountId));

    // One member is no longer linked to anyone.
    if ((left?.count ?? 0) < 2) {
      await tx.delete(accountLinks).where(eq(accountLinks.accountId, accountId));
    }

    const mine = await auditedMember(home.orgId, home.userId);
    const theirs = await auditedMember(organizationId, link.userId);

    if (mine && theirs) await recordBoth('auth.workspace_unlinked', [mine, theirs]);
  });
};

/**
 * After a change that ends the member's other sessions but keeps this one (a password change,
 * turning on two-factor sign-in), their link follows to the new session version, so linked
 * sessions keep working. A link that had already ended stays ended. In the request's scope.
 */
export const keepLink = (userId: string, previousVersion: number) =>
  db()
    .update(accountLinks)
    .set({
      sessionVersion: sql`(select ${users.sessionVersion} from ${users} where ${users.id} = ${userId})`,
    })
    .where(and(eq(accountLinks.userId, userId), eq(accountLinks.sessionVersion, previousVersion)));
