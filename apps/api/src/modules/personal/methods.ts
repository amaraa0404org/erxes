import type { PersonIdentity } from '@erxes/extension';
import { accountIdentities, accountLogins, withSystem } from '@erxes/core-db';
import { and, eq, sql } from 'drizzle-orm';
import { fail } from '~/http/errors';
import type { CoreContext } from '~/orpc';
import { connectIdentity, type Identity, loginByEmail, normalEmail } from './accounts';
import { recordAccountEvent } from './activity';
import { enter } from './enter';
import type { Person } from './session';
import { isLogin, proveEmail, welcomeNewcomer } from './signIn';

/** The account a sign-in method's person already uses, and its use now. */
const connectedAccount = ({ method, subject }: Identity) =>
  withSystem('find account by identity', async (tx) => {
    const [row] = await tx
      .update(accountIdentities)
      .set({ lastUsedAt: sql`now()` })
      .where(and(eq(accountIdentities.method, method), eq(accountIdentities.subject, subject)))
      .returning({ accountId: accountIdentities.accountId });

    if (!row) return null;

    const [login] = await tx
      .select()
      .from(accountLogins)
      .where(eq(accountLogins.accountId, row.accountId))
      .limit(1);

    return login ?? null;
  });

const takenElsewhere = (label: string) =>
  fail('TAKEN', `This ${label} account belongs to another erxes account`, { field: 'method' });

/** Connects a sign-in method to the account of the person signed in here. */
export const connectMethod = async (
  person: Person,
  method: { id: string; label: string },
  { subject, email }: PersonIdentity,
) => {
  const identity = { method: method.id, subject };
  const current = await connectedAccount(identity);

  if (current?.accountId === person.accountId) return;

  if (current) throw takenElsewhere(method.label);

  await withSystem('connect a sign-in method', async (tx) => {
    // Another account at the same service takes the first one's place.
    await tx
      .delete(accountIdentities)
      .where(
        and(
          eq(accountIdentities.accountId, person.accountId),
          eq(accountIdentities.method, method.id),
        ),
      );

    if (!(await connectIdentity(tx, person.accountId, normalEmail(email), identity))) {
      throw takenElsewhere(method.label);
    }

    await recordAccountEvent(tx, person.accountId, 'account.method_connected', {
      method: method.id,
    });
  });
};

/**
 * Signs in the person a method vouched for. Their id there finds the account. The first time, a
 * proved email does: the service checked the mailbox, as a code would. An email it didn't check
 * matches nobody, or anyone could type yours there and open your account.
 */
export const enterWithIdentity = async (
  context: CoreContext,
  method: { id: string; label: string },
  given: PersonIdentity,
) => {
  const identity = { method: method.id, subject: given.subject };
  const arrival = { method: method.id, how: method.id };
  const connected = await connectedAccount(identity);

  if (connected) return enter(context, connected, arrival);

  if (!given.emailVerified) {
    throw fail(
      'EMAIL_REQUIRED',
      `${method.label} didn't confirm that ${given.email} is yours. Sign in with a code emailed to you, then connect ${method.label} in Security.`,
    );
  }

  const email = normalEmail(given.email);
  const known = await loginByEmail(email);

  if (known) {
    const linked = await withSystem('connect a sign-in method', async (tx) => {
      const isNew = await connectIdentity(tx, known.accountId, email, identity);

      if (isNew) {
        await recordAccountEvent(tx, known.accountId, 'account.method_connected', {
          method: method.id,
        });
      }

      return isNew;
    });

    // They connected a different account of the same service before.
    if (!linked) {
      throw fail(
        'TAKEN',
        `Your erxes account uses another ${method.label} account. Sign in with that one, or with a code emailed to you.`,
        { field: 'method' },
      );
    }

    return enter(context, known.emailVerifiedAt ? known : await proveEmail(known, null), arrival);
  }

  const outcome = await welcomeNewcomer(
    {
      email,
      fullName: given.fullName?.trim().slice(0, 100) || null,
      avatarUrl: given.avatarUrl ?? null,
      identity,
    },
    null,
  );

  return isLogin(outcome) ? enter(context, outcome, arrival) : outcome;
};
