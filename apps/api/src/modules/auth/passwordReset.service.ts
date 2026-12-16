import type { coreContract } from '@erxes/core-contract';
import type { InferContractRouterInputs } from '@orpc/contract';
import {
  authTokens,
  organizations,
  runAs,
  type Transaction,
  users,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import { and, eq, gt, isNotNull, isNull, sql } from 'drizzle-orm';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { atSubdomain, notDeleted } from '~/modules/organizations/live';
import { recordAudit } from '~/modules/audit/audit.service';
import { appPageLink, sendEmail } from '~/modules/email/email';
import { hashPassword } from '~/lib/crypto';
import { recoverAccount } from '../personal/login';
import { asMember } from './account.service';
import { invalidLink, issue, redeem, RESET_MINUTES } from './tokens.service';

type ResetRequest = InferContractRouterInputs<typeof coreContract>['auth']['requestPasswordReset'];

/**
 * Emails a reset link to an active member with this email (at the organisation given by id
 * (CORE_MULTI_ORG) or subdomain, else every organisation they belong to, each email naming its
 * own). The answer never says whether one exists; at most 5 links an hour per member.
 */
export const requestPasswordReset = async (input: ResetRequest) => {
  const email = input.email.trim().toLowerCase();
  const { organizationId } = input;

  if (organizationId && !config.auth.multiOrg) {
    throw fail('NOT_ENABLED', 'Naming the organisation by id needs CORE_MULTI_ORG');
  }

  if (config.auth.multiOrg && !input.subdomain && !organizationId && (await recoverAccount(email)))
    return { ok: true as const };

  const lookup = (tx: Transaction) =>
    tx
      .select({
        id: users.id,
        orgId: users.orgId,
        role: users.role,
        organization: organizations.name,
        subdomain: organizations.subdomain,
      })
      .from(users)
      .innerJoin(organizations, eq(organizations.id, users.orgId))
      .where(
        and(
          sql`lower(${users.email}) = ${email}`,
          eq(users.status, 'active'),
          eq(users.canSignIn, true),
          config.auth.multiOrg ? isNotNull(users.passwordHash) : undefined,
          // erxes support has no password: it comes in only through erxes.io's link.
          eq(users.isSupport, false),
          input.subdomain ? atSubdomain(input.subdomain) : notDeleted,
        ),
      )
      .limit(10);

  // Named by id, the lookup runs in that organisation's scope.
  const members = organizationId
    ? await withOrg(organizationId, lookup)
    : await withSystem('password reset lookup', lookup);

  // Each member in their own organisation's scope, side by side.
  await Promise.all(
    members.map((member) =>
      withOrg(member.orgId, async (tx) => {
        const [recent] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(authTokens)
          .where(
            and(
              eq(authTokens.userId, member.id),
              eq(authTokens.purpose, 'password_reset'),
              gt(authTokens.createdAt, sql`now() - interval '1 hour'`),
            ),
          );

        if ((recent?.count ?? 0) >= 5) return;

        const issued = await issue(tx, [member], 'password_reset');
        const app = await appPageLink(tx, '');

        await sendEmail(
          tx,
          member.orgId,
          issued.map(({ token }) => ({
            to: email,
            template: 'password_reset' as const,
            data: {
              organization: member.organization,
              link: `${app}/reset-password?token=${encodeURIComponent(token)}`,
              minutes: RESET_MINUTES,
            },
          })),
          { source: 'account', sourceId: member.id },
        );
        await runAs(asMember(member), () =>
          recordAudit(tx, {
            action: 'auth.password_reset_requested',
            targetType: 'user',
            targetId: member.id,
            targetLabel: email,
          }),
        );
      }),
    ),
  );

  return { ok: true as const };
};

/** Sets the new password, ends every other session, uses up the link. */
export const resetPassword = async (input: { token: string; password: string }) => {
  const row = await redeem(input.token, 'password_reset');
  const passwordHash = await hashPassword(input.password);

  await withOrg(row.orgId, async (tx) => {
    const [used] = await tx
      .update(authTokens)
      .set({ usedAt: sql`now()` })
      .where(and(eq(authTokens.id, row.id), isNull(authTokens.usedAt)))
      .returning({ id: authTokens.id });

    // Used twice at once: only one wins.
    if (!used) throw invalidLink();

    const [user] = await tx
      .update(users)
      .set({
        passwordHash,
        sessionVersion: sql`${users.sessionVersion} + 1`,
        updatedAt: sql`now()`,
      })
      .where(and(eq(users.id, row.userId), eq(users.status, 'active')))
      .returning({ id: users.id, role: users.role, email: users.email });

    if (!user) throw invalidLink();

    await runAs(asMember(user), () =>
      recordAudit(tx, {
        action: 'auth.password_reset',
        targetType: 'user',
        targetId: row.userId,
        targetLabel: user.email,
      }),
    );
  });

  return { orgId: row.orgId, userId: row.userId };
};
