import { caller, organizations, requestOrgId, users, withOrg } from '@erxes/core-db';
import type { Visitor } from '@erxes/extension';
import { eq } from 'drizzle-orm';
import type { Request } from 'express';
import { can, fromBrowser } from '~/http/access';
import { fail } from '~/http/errors';
import { seatCount } from '~/modules/organizations/workspaces.service';
import { profileOf } from '~/modules/personal/profile';
import { requestedOrg } from '~/http/requestedOrg';

/** The member in their workspace: a browser's session only, not a key, an app or an agent. */
const memberVisitor = async (accountId: string | null): Promise<Visitor> => {
  const who = caller();

  if (who.type !== 'user' || !fromBrowser(who)) {
    throw fail('NOT_ALLOWED', 'This needs a member signed in to erxes');
  }

  const orgId = requestOrgId();

  return withOrg(orgId, async (tx) => {
    const [row] = await tx
      .select({ email: users.email, fullName: users.fullName, name: organizations.name })
      .from(users)
      .innerJoin(organizations, eq(organizations.id, users.orgId))
      .where(eq(users.id, who.userId))
      .limit(1);

    if (!row) throw fail('UNAUTHORIZED', 'Sign in to continue');

    return {
      accountId,
      email: row.email ?? '',
      fullName: row.fullName,
      workspace: {
        orgId,
        name: row.name,
        userId: who.userId,
        owner: who.role === 'owner' && !who.support,
        managesPlugins: can(who, 'plugins.manage'),
        support: Boolean(who.support),
        seats: await seatCount(tx),
      },
    };
  });
};

/** Who opened an extension's address: the member, or the person when no workspace is named. */
export const visitorOf = async (req: Request): Promise<Visitor> => {
  if (!req.personal || requestedOrg(req)) return memberVisitor(req.personal?.accountId ?? null);

  const { email, fullName } = await profileOf(req.personal);

  return { accountId: req.personal.accountId, email, fullName, workspace: null };
};
