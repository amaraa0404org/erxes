import type { PersonIdentity } from '@erxes/extension';
import { accountIdentities, withSystem } from '@erxes/core-db';
import { and, eq } from 'drizzle-orm';
import { fail } from '~/http/errors';
import type { CoreContext } from '~/orpc';
import {
  accountByEmail,
  connectIdentity,
  createAccount,
  type Identity,
  normalEmail,
} from './accounts';
import { recordAccountEvent } from './activity';
import { enterAs } from './enter';
import { nameInWorkspaces } from './claimMembers';
import { refuseUninvited } from './newAccounts';
import { proveEmail, takeOver } from './provenEmail';
import type { Person } from './session';

/** The account a sign-in method's person already uses. */
const connectedAccount = async ({ method, subject }: Identity) => {
  const [row] = await withSystem('find account by identity', (tx) =>
    tx
      .select({ accountId: accountIdentities.accountId })
      .from(accountIdentities)
      .where(and(eq(accountIdentities.method, method), eq(accountIdentities.subject, subject)))
      .limit(1),
  );

  return row?.accountId;
};

const takenElsewhere = (label: string) =>
  fail('TAKEN', `This ${label} account belongs to another erxes account`, { field: 'method' });

/** Connects a sign-in method to the account of the person signed in here. */
export const connectMethod = async (
  person: Person,
  method: { id: string; label: string },
  { subject, email, emailVerified }: PersonIdentity,
) => {
  const identity = { method: method.id, subject };
  const current = await connectedAccount(identity);

  if (current === person.accountId) return;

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

  if (emailVerified && normalEmail(email) === person.email) await proveEmail(person);
};

/** Connects a method the first time it signs in someone who has an account already. */
const connectKnown = async (
  accountId: string,
  email: string,
  identity: Identity,
  label: string,
) => {
  const linked = await withSystem('connect a sign-in method', async (tx) => {
    const isNew = await connectIdentity(tx, accountId, email, identity);

    if (isNew) {
      await recordAccountEvent(tx, accountId, 'account.method_connected', {
        method: identity.method,
      });
    }

    return isNew;
  });

  // They connected a different account of the same service before.
  if (!linked) {
    throw fail(
      'TAKEN',
      `Your erxes account uses another ${label} account. Sign in with that one, or with a code emailed to you.`,
      { field: 'method' },
    );
  }
};

/**
 * The account of the person a method vouched for. Their id there finds it. The first time, a
 * proved email does: the service checked the mailbox, as a code would. An email it didn't check
 * matches nobody, or anyone could type yours there and open your account.
 */
const accountOf = async (method: { id: string; label: string }, given: PersonIdentity) => {
  const identity = { method: method.id, subject: given.subject };
  const connected = await connectedAccount(identity);

  if (connected) return connected;

  const email = normalEmail(given.email);
  const known = given.emailVerified ? await accountByEmail(email) : undefined;

  if (!given.emailVerified) {
    throw fail(
      'EMAIL_REQUIRED',
      `${method.label} didn't confirm that ${given.email} is yours. Sign in with a code emailed to you, then connect ${method.label} in Security.`,
    );
  }

  if (known) {
    if (!known.emailVerified) {
      await withSystem('a mailbox proved', (tx) => takeOver(tx, known.id, {}));
    }

    await connectKnown(known.id, email, identity, method.label);

    return known.id;
  }

  await refuseUninvited(email, method.id);

  return createAccount({
    email,
    fullName: given.fullName?.trim().slice(0, 100) || (await nameInWorkspaces(email)),
    avatarUrl: given.avatarUrl ?? null,
    identity,
  });
};

/** Signs in the person a method vouched for, with a new account when they have none. */
export const enterWithIdentity = async (
  context: CoreContext,
  method: { id: string; label: string },
  given: PersonIdentity,
) => enterAs(context, await accountOf(method, given), { method: method.id, how: method.id });
