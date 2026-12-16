import { accountLogins, accountMembers, users, withSystem } from '@erxes/core-db';
import { eq, inArray } from 'drizzle-orm';
import { fail } from '~/http/errors';
import { hashPassword } from '~/lib/crypto';
import { recordAccountEvent, resolveMyAccount } from '../profile/personalAccount';
import { lockLinks, workspacesOf } from '../workspaces/links';
import { proveHome } from '../workspaces/proof';
import { type personOf, registrationOpen } from './session';

/** Convert a verified member's private data in place. The old workspace password
 * remains usable in legacy mode but can never reopen the independent vault. */
export const upgrade = async (
  person: ReturnType<typeof personOf>,
  current: string,
  password: string,
) => {
  const { home, accountId } = person;

  if (!home || !registrationOpen()) throw fail('NOT_ENABLED', 'Account creation is disabled');

  if (current === password)
    throw fail('SAME_PASSWORD', 'Choose a separate password for the account');
  await proveHome(home, current);
  const passwordHash = await hashPassword(password);

  return withSystem('upgrade member login', async (tx) => {
    await lockLinks(tx);
    const mine = await resolveMyAccount(home);

    const rows = await tx
      .select()
      .from(accountMembers)
      .where(eq(accountMembers.accountId, accountId))
      .for('update');

    if (mine.accountId !== accountId || mine.kind !== 'own' || rows.length !== 1)
      throw fail('NOT_ALLOWED', 'End profile sharing before moving your sign-in');
    const spaces = await workspacesOf(home);

    const members = await tx
      .select({
        orgId: users.orgId,
        userId: users.id,
        version: users.sessionVersion,
        email: users.email,
        mfa: users.totpEnabledAt,
      })
      .from(users)
      .where(
        inArray(
          users.id,
          spaces.map((s) => s.userId),
        ),
      )
      .for('update');

    const verified = await workspacesOf(home);

    if (verified.length !== spaces.length)
      throw fail('UNAUTHORIZED', 'Verify your memberships again');

    const primary = members.find((m) => m.userId === home.userId && m.orgId === home.orgId);

    if (
      !primary ||
      primary.version !== home.sessionVersion ||
      primary.email !== person.email ||
      members.length !== spaces.length
    )
      throw fail('UNAUTHORIZED', 'Sign in again');

    if (members.some((m) => m.mfa))
      throw fail(
        'NOT_ALLOWED',
        'This sign-in uses two-factor verification. Keep your existing sign-in.',
      );
    const grants = members.map(({ orgId, userId, version }) => ({ orgId, userId, version }));

    const [login] = await tx
      .insert(accountLogins)
      .values({ accountId, email: person.email.toLowerCase(), passwordHash, grants })
      .onConflictDoNothing()
      .returning();

    if (!login) throw fail('TAKEN', 'An account already uses this email', { field: 'email' });
    await tx.delete(accountMembers).where(eq(accountMembers.accountId, accountId));
    await recordAccountEvent(tx, accountId, 'account.updated', home, { fields: ['login'] });

    return login;
  });
};
