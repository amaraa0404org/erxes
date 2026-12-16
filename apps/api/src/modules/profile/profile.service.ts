import { accounts, type Transaction, withAccount, withSystem } from '@erxes/core-db';
import type { ProfileChange } from '@erxes/core-contract';
import { eq, sql } from 'drizzle-orm';
import { fail } from '~/http/errors';
import { membershipsOf } from './accountMembers';
import {
  type MyAccount,
  type PersonalSession,
  recordAccountEvent,
  resolveMyAccount,
} from './personalAccount';

const accountRow = async (tx: Transaction, accountId: string) => {
  const [row] = await tx.select().from(accounts).where(eq(accounts.id, accountId)).limit(1);

  // The resolver just proved it: a missing row means the account was removed meanwhile.
  if (!row) throw fail('UNAUTHORIZED', 'Sign in to continue');

  return row;
};

/**
 * The person's profile as `profile.get` answers: the account, its home and the memberships that
 * open it. Run inside a system scope, so `then` (a share, an unshare) and the answer read the
 * account as one transaction leaves it.
 */
export const profileOf = (home: PersonalSession, then?: (me: MyAccount) => Promise<unknown>) =>
  withSystem('profile', async () => {
    const first = await resolveMyAccount(home);

    if (then) await then(first);

    // An unshare of the home membership itself leaves it with its own account.
    const me = then ? await resolveMyAccount(home) : first;
    const memberships = await membershipsOf(me);
    const row = await withAccount(me.accountId, (tx) => accountRow(tx, me.accountId));

    return { ...row, homeOrgId: home.orgId, memberships };
  });

/** Applies a change to the account; fields left out stay, and its log names the fields. */
export const updateProfile = (home: PersonalSession, input: ProfileChange) =>
  profileOf(home, (me) =>
    withAccount(me.accountId, async (tx) => {
      const { appearance, ...fields } = input;

      await tx
        .update(accounts)
        .set({
          ...fields,
          appearance:
            appearance && sql`${accounts.appearance} || ${JSON.stringify(appearance)}::jsonb`,
          updatedAt: sql`now()`,
        })
        .where(eq(accounts.id, me.accountId));

      await recordAccountEvent(tx, me.accountId, 'account.updated', home, {
        fields: Object.keys(input).toSorted(),
      });
    }),
  );
