import { caller, organizations, requestOrgId, users, withOrg } from '@erxes/core-db';
import type { Visitor } from '@erxes/extension';
import { eq } from 'drizzle-orm';
import type { Request } from 'express';
import { config } from '~/config';
import { can, fromBrowser } from '~/http/access';
import type { Person } from '~/http/accountSession';
import { fail } from '~/http/errors';
import { requestedOrg } from '~/http/requestedOrg';
import { seatCount } from '~/modules/organizations/workspaceRows';
import { profileOf } from '~/modules/personal/profile';
import { provedEmail } from '~/modules/personal/provenEmail';

/** Where one organisation has the server, its admins say who everybody is. */
const sureEmail = (person: Person | undefined, memberEmail: string | null) => {
  if (person) return provedEmail(person);

  return config.auth.multiOrg ? '' : (memberEmail ?? '');
};

/** The member in their workspace: a browser's session only, not a key, an app or an agent. */
const memberVisitor = async (person: Person | undefined): Promise<Visitor> => {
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
      accountId: person?.accountId ?? null,
      email: sureEmail(person, row.email),
      fullName: row.fullName,
      workspace: {
        orgId,
        name: row.name,
        memberEmail: row.email,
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
  if (!req.personal || requestedOrg(req)) return memberVisitor(req.personal);

  const { fullName } = await profileOf(req.personal);

  return {
    accountId: req.personal.accountId,
    email: provedEmail(req.personal),
    fullName,
    workspace: null,
  };
};
