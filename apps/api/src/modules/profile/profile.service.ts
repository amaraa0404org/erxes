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

type AccountRow = typeof accounts.$inferSelect;

export const mergeLinks = (
  current: Record<string, string>,
  patch: NonNullable<ProfileChange['links']>,
) => {
  const next = { ...current };

  for (const [key, value] of Object.entries(patch)) {
    if (value?.trim()) next[key] = value.trim();
    else delete next[key];
  }

  return next;
};

const mergeNotificationGroups = (
  current: AccountRow['notificationGroups'],
  patch: NonNullable<ProfileChange['notificationGroups']>,
) => {
  if ('security' in patch) throw fail('NOT_ALLOWED', 'Security notifications are always on');

  return { ...current, ...patch };
};

/** Applies a `ProfileChange` onto an account row inside an active account transaction. */
export const applyAccountChange = async (
  tx: Transaction,
  accountId: string,
  input: ProfileChange,
) => {
  const { appearance, links, notificationGroups, ...fields } = input;
  const current = links || notificationGroups ? await accountRow(tx, accountId) : null;

  await tx
    .update(accounts)
    .set({
      ...fields,
      ...(links && current ? { links: mergeLinks(current.links, links) } : {}),
      ...(notificationGroups && current
        ? {
            notificationGroups: mergeNotificationGroups(
              current.notificationGroups,
              notificationGroups,
            ),
          }
        : {}),
      appearance: appearance && sql`${accounts.appearance} || ${JSON.stringify(appearance)}::jsonb`,
      updatedAt: sql`now()`,
    })
    .where(eq(accounts.id, accountId));
};

/** Applies a change to the account; fields left out stay, and its log names the fields. */
export const updateProfile = (home: PersonalSession, input: ProfileChange) =>
  profileOf(home, (me) =>
    withAccount(me.accountId, async (tx) => {
      await applyAccountChange(tx, me.accountId, input);
      await recordAccountEvent(tx, me.accountId, 'account.updated', home, {
        fields: Object.keys(input).toSorted(),
      });
    }),
  );
