import type { coreContract } from '@erxes/core-contract';
import { type Caller, caller, db, users } from '@erxes/core-db';
import type { InferContractRouterInputs } from '@orpc/contract';
import { eq, sql } from 'drizzle-orm';
import { fail } from '~/http/errors';
import { recordAudit } from '~/modules/audit/audit.service';
import { hashPassword, verifyPassword } from '~/lib/crypto';

/**
 * The member a sign-in flow found, as the caller of what it records for them
 * (`runAs(asMember(user), ...)`). They hold no permissions until the session
 * they get at the end of the flow.
 */
export const asMember = (user: { id: string; role: string }): Caller => ({
  type: 'user',
  userId: user.id,
  role: user.role,
  permissions: [],
});

/**
 * A member changes their own password, once this browser confirmed it is them. One who has none
 * yet (they came in another way: a code, Google) sets their first one: being signed in is enough,
 * there is nothing to confirm with. (Managers set others' passwords with `users.setPassword`.)
 */
export const changeOwnPassword = async (newPassword: string) => {
  const { userId, support } = caller('user');

  // A password would let erxes support in after the visit.
  if (support) throw fail('NOT_ALLOWED', 'erxes support signs in only through erxes.io');

  const tx = db();

  const [user] = await tx
    .select({ email: users.email, passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, userId))
    // Nobody sets a first password meanwhile.
    .for('update')
    .limit(1);

  if (!user) throw fail('UNAUTHORIZED', 'Sign in to continue');

  if (await verifyPassword(newPassword, user.passwordHash)) {
    throw fail('SAME_PASSWORD', 'Choose a password different from the current one');
  }

  await tx
    .update(users)
    .set({
      passwordHash: await hashPassword(newPassword),
      sessionVersion: sql`${users.sessionVersion} + 1`,
      updatedAt: sql`now()`,
    })
    .where(eq(users.id, userId));
  await recordAudit(tx, {
    action: user.passwordHash === null ? 'auth.password_set' : 'auth.password_changed',
    targetType: 'user',
    targetId: userId,
    targetLabel: user.email,
  });
};

/** Ends every session of the member; the caller keeps this browser's. */
export const signOutEverywhere = async () => {
  const { userId } = caller('user');
  const tx = db();

  await tx
    .update(users)
    .set({ sessionVersion: sql`${users.sessionVersion} + 1`, updatedAt: sql`now()` })
    .where(eq(users.id, userId));
  await recordAudit(tx, {
    action: 'auth.signed_out_everywhere',
    targetType: 'user',
    targetId: userId,
  });
};

/** The member's current session version (to sign a session that survives a change). */
export const sessionVersionOf = async (userId: string) => {
  const [row] = await db()
    .select({ sessionVersion: users.sessionVersion })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  return row?.sessionVersion ?? 1;
};

/** The member's appearance choices: the fields sent replace the saved ones, the rest stay. */
export const updateAppearance = async (
  input: InferContractRouterInputs<typeof coreContract>['auth']['updateAppearance'],
) => {
  const [row] = await db()
    .update(users)
    .set({ appearance: sql`${users.appearance} || ${JSON.stringify(input)}::jsonb` })
    .where(eq(users.id, caller('user').userId))
    .returning({ appearance: users.appearance });

  if (!row) throw fail('UNAUTHORIZED', 'Sign in to continue');

  return row.appearance;
};
