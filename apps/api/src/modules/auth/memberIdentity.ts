import type { PersonIdentity } from '@erxes/extension';
import { type Db, newId, userIdentities, users, withOrg } from '@erxes/core-db';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { fail } from '~/http/errors';
import { getSession, recordSignedIn } from './auth.service';
import { organizationOf } from './providerSignIn.service';
import { activateInvited } from './tokens.service';
import { assertNotLockedOut, twoFactorChallenge } from './twoFactor.service';

interface Method {
  id: string;
  label: string;
}

/** Apart from plugins' providers, which name themselves. */
const providerOf = (method: Method) => `sign-in:${method.id}`;

const connectedMember = async (tx: Db, method: Method, subject: string) => {
  const [row] = await tx
    .select({ user: users })
    .from(userIdentities)
    .innerJoin(users, eq(users.id, userIdentities.userId))
    .where(
      and(eq(userIdentities.provider, providerOf(method)), eq(userIdentities.subject, subject)),
    )
    .limit(1);

  return row?.user;
};

/** The first time: the member, or the person invited, with the email the service checked. */
const memberWithEmail = async (tx: Db, method: Method, identity: PersonIdentity) => {
  const email = identity.email.trim().toLowerCase();

  if (!identity.emailVerified) {
    throw fail('EMAIL_REQUIRED', `${method.label} didn't confirm that ${email} is yours`);
  }

  const [user] = await tx
    .select()
    .from(users)
    .where(
      and(
        sql`lower(${users.email}) = ${email}`,
        inArray(users.status, ['active', 'invited']),
        eq(users.canSignIn, true),
        eq(users.isSupport, false),
      ),
    )
    .limit(1);

  if (!user) {
    throw fail('NOT_A_MEMBER', `Nobody here uses ${email}. Ask your admin to invite you.`);
  }

  await tx
    .insert(userIdentities)
    .values({
      id: newId(),
      userId: user.id,
      provider: providerOf(method),
      subject: identity.subject,
    })
    .onConflictDoNothing();

  return user.status === 'invited'
    ? ((await activateInvited(tx, user.id, { passwordHash: null })) ?? user)
    : user;
};

/** A server with one organisation: signs in its member whom the method vouched for. */
export const signInMemberWithIdentity = async (
  method: Method,
  identity: PersonIdentity,
  host: string | undefined,
) => {
  const orgId = await organizationOf({}, host);

  if (!orgId) throw fail('ORGANIZATION_REQUIRED', 'Sign in at your organisation address');

  const user = await withOrg(
    orgId,
    async (tx) =>
      (await connectedMember(tx, method, identity.subject)) ??
      (await memberWithEmail(tx, method, identity)),
  );

  await assertNotLockedOut(orgId, user.id);

  if (user.status !== 'active' || !user.canSignIn) {
    throw fail('NOT_A_MEMBER', 'Your account here is turned off. Ask your admin.');
  }

  if (user.totpEnabledAt) {
    return {
      twoFactorRequired: true as const,
      challenge: await twoFactorChallenge(orgId, user.id),
    };
  }

  await recordSignedIn(user, { method: method.id });

  return getSession(orgId, user.id);
};
