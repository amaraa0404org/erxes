import {
  accountMembers,
  db,
  organizations,
  runAs,
  type Transaction,
  users,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import { PROFILE_MEMBERSHIPS_MAX } from '@erxes/core-contract';
import { and, asc, eq, isNull, or, sql } from 'drizzle-orm';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { linkedMemberOf } from '~/http/linkedOrg';
import { inOrder } from '~/lib/sequence';
import { recordAudit } from '~/modules/audit/audit.service';
import { asMember } from '~/modules/auth/account.service';
import { type HomeSession, lockLinks } from '~/modules/workspaces/links';
import { type MyAccount, recordAccountEvent } from './personalAccount';

/**
 * The memberships that open the account now: active, signing in, in an organisation that isn't
 * deleted, at the session version they were bound at. Shared ones only while multi-organisation
 * sessions are on. The home membership first, then by organisation name.
 */
export const membershipsOf = async (me: MyAccount) => {
  const rows = await withSystem('profile memberships', (tx) =>
    tx
      .select({
        orgId: accountMembers.orgId,
        name: organizations.name,
        userId: accountMembers.userId,
        kind: accountMembers.kind,
      })
      .from(accountMembers)
      .innerJoin(
        users,
        and(
          eq(users.orgId, accountMembers.orgId),
          eq(users.id, accountMembers.userId),
          eq(users.sessionVersion, accountMembers.sessionVersion),
        ),
      )
      .innerJoin(organizations, eq(organizations.id, accountMembers.orgId))
      .where(
        and(
          eq(accountMembers.accountId, me.accountId),
          eq(users.status, 'active'),
          eq(users.canSignIn, true),
          isNull(organizations.deletedAt),
          config.auth.multiOrg ? undefined : eq(accountMembers.kind, 'own'),
        ),
      )
      .orderBy(asc(organizations.name), asc(organizations.id))
      .limit(PROFILE_MEMBERSHIPS_MAX),
  );

  const isHome = (row: (typeof rows)[number]) =>
    row.orgId === me.home.orgId && row.userId === me.home.userId;

  return [...rows.filter(isHome), ...rows.filter((row) => !isHome(row))];
};

/** Each member's organisation records the change, as that member, naming the other's. */
const recordInEach = (action: string, members: HomeSession[]) =>
  inOrder(members, (member, index) =>
    withOrg(member.orgId, async (tx) => {
      const [row] = await tx
        .select({ id: users.id, role: users.role, email: users.email })
        .from(users)
        .where(eq(users.id, member.userId))
        .limit(1);

      if (!row) return;

      await runAs(asMember(row), () =>
        recordAudit(tx, {
          action,
          targetType: 'user',
          targetId: row.id,
          targetLabel: row.email,
          metadata: { organizationId: members[members.length - 1 - index]?.orgId },
        }),
      );
    }),
  );

const notLinked = () => fail('NOT_FOUND', 'This organisation is not linked');

/** The member's rows in `orgId` and any other member there that reaches the account. */
const rowsAround = (orgId: string, userId: string, accountId: string) =>
  withOrg(orgId, (tx) =>
    tx
      .select({
        userId: accountMembers.userId,
        kind: accountMembers.kind,
        accountId: accountMembers.accountId,
        holds: sql<boolean>`${accountMembers.sessionVersion} = ${users.sessionVersion}`,
      })
      .from(accountMembers)
      .innerJoin(users, eq(users.id, accountMembers.userId))
      .where(or(eq(accountMembers.userId, userId), eq(accountMembers.accountId, accountId))),
  );

/**
 * Gives the session's linked member in `organizationId` this account: signing in there opens it
 * too, at that member's session version. The member's own account stays as it is, for when the
 * share ends; an account shared to it before is replaced. Inside the resolver's system scope.
 */
export const shareAccount = async (me: MyAccount, organizationId: string) => {
  if (!config.auth.multiOrg) {
    throw fail('NOT_ENABLED', 'Linking organisations is off on this server (CORE_MULTI_ORG)');
  }

  await withSystem('profile share', async (tx) => {
    // Before the link is read: an unlink can't come between the check and the share.
    await lockLinks(tx);

    const linked =
      organizationId === me.home.orgId ? null : await linkedMemberOf(me.home, organizationId);

    if (!linked) throw notLinked();

    const target = { orgId: organizationId, userId: linked.member.userId };
    const rows = await rowsAround(target.orgId, target.userId, me.accountId);
    const holder = rows.find((row) => row.accountId === me.accountId);

    // Its own account already, or shared to it already.
    if (holder?.holds && holder.userId === target.userId) return;

    if (holder?.holds) {
      throw fail('TAKEN', 'Another member of that organisation uses this profile', {
        field: 'organizationId',
      });
    }

    const replaced = rows.find(
      (row) =>
        row.userId === target.userId && row.kind === 'joined' && row.accountId !== me.accountId,
    );

    await withOrg(target.orgId, async (orgTx) => {
      // A binding to the account there that ended (reset, disabled) gives way to the proved one.
      if (holder) {
        await orgTx
          .delete(accountMembers)
          .where(
            and(eq(accountMembers.userId, holder.userId), eq(accountMembers.kind, holder.kind)),
          );
      }

      await orgTx
        .insert(accountMembers)
        .values({
          userId: target.userId,
          accountId: me.accountId,
          kind: 'joined',
          sessionVersion: linked.sessionVersion,
        })
        .onConflictDoUpdate({
          target: [accountMembers.orgId, accountMembers.userId, accountMembers.kind],
          set: {
            accountId: me.accountId,
            sessionVersion: linked.sessionVersion,
            createdAt: sql`now()`,
          },
        });
    });

    await recordAccountEvent(tx, me.accountId, 'account.shared', me.home, target);

    if (replaced) {
      await recordAccountEvent(tx, replaced.accountId, 'account.unshared', me.home, {
        ...target,
        reason: 'replaced',
      });
    }

    await recordInEach('auth.profile_shared', [me.home, target]);
  });
};

/**
 * The account's member in `organizationId`, the home one included, goes back to its own account.
 * Inside the resolver's system scope. Ending a share needs no link: it only takes access away.
 */
export const unshareAccount = (me: MyAccount, organizationId: string) =>
  withSystem('profile unshare', async (tx) => {
    await lockLinks(tx);

    const [row] = await withOrg(organizationId, (orgTx) =>
      orgTx
        .delete(accountMembers)
        .where(and(eq(accountMembers.accountId, me.accountId), eq(accountMembers.kind, 'joined')))
        .returning({ userId: accountMembers.userId }),
    );

    if (!row) throw fail('NOT_FOUND', 'This profile is not shared there');

    const target = { orgId: organizationId, userId: row.userId };

    await recordAccountEvent(tx, me.accountId, 'account.unshared', me.home, target);

    await recordInEach(
      'auth.profile_unshared',
      organizationId === me.home.orgId ? [me.home] : [me.home, target],
    );
  });

/**
 * A member leaves its link group (`workspaces.unlink`): it stops reaching an account shared to
 * it, and members it shared its own account with stop reaching that. Each account keeps its data
 * and its own member. Inside the unlink's system scope.
 */
export const releaseMember = async (tx: Transaction, member: HomeSession, actor: HomeSession) => {
  const { own, left } = await withOrg(member.orgId, async (orgTx) => {
    const [ownRow] = await orgTx
      .select({ accountId: accountMembers.accountId })
      .from(accountMembers)
      .where(and(eq(accountMembers.userId, member.userId), eq(accountMembers.kind, 'own')))
      .limit(1);

    const removed = await orgTx
      .delete(accountMembers)
      .where(and(eq(accountMembers.userId, member.userId), eq(accountMembers.kind, 'joined')))
      .returning({ accountId: accountMembers.accountId });

    return { own: ownRow?.accountId, left: removed };
  });

  // Across organisations: whoever was shared the member's own account.
  const others = own
    ? await tx
        .delete(accountMembers)
        .where(and(eq(accountMembers.accountId, own), eq(accountMembers.kind, 'joined')))
        .returning({ orgId: accountMembers.orgId, userId: accountMembers.userId })
    : [];

  await inOrder(left, (row) =>
    recordAccountEvent(tx, row.accountId, 'account.unshared', actor, {
      ...member,
      reason: 'unlinked',
    }),
  );

  await inOrder(others, (row) =>
    own
      ? recordAccountEvent(tx, own, 'account.unshared', actor, { ...row, reason: 'unlinked' })
      : Promise.resolve(),
  );
};

/**
 * After a change the member made from this session that ends their other sessions (a password
 * change, two-factor sign-in, sign-out everywhere), their account bindings follow to the new
 * session version. A binding that had already ended stays ended. In the request's scope.
 */
export const keepAccount = (userId: string, previousVersion: number) =>
  db()
    .update(accountMembers)
    .set({
      sessionVersion: sql`(select ${users.sessionVersion} from ${users} where ${users.id} = ${userId})`,
    })
    .where(
      and(eq(accountMembers.userId, userId), eq(accountMembers.sessionVersion, previousVersion)),
    );
