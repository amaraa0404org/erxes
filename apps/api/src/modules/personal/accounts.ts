import {
  accountIdentities,
  accountLogins,
  accounts,
  newId,
  type Transaction,
  withAccount,
  withSystem,
} from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { extensions } from '~/extensions/extensions';
import { fail } from '~/http/errors';
import { inTurn } from '~/lib/inTurn';
import { setupRequired } from '../setup/setup.service';
import { splitFullName } from '../users/userProfile';
import { recordAccountEvent } from './activity';
import { isKnownEmail } from './membership';
import { registrationOpen } from './session';

export type Login = typeof accountLogins.$inferSelect;

export const normalEmail = (email: string) => email.trim().toLowerCase();

export const loginByEmail = async (email: string) => {
  const [login] = await withSystem('find account by email', (tx) =>
    tx.select().from(accountLogins).where(eq(accountLogins.email, email)).limit(1),
  );

  return login;
};

/** Changes the login, and returns it as it is now. */
export const updateLogin = async (
  accountId: string,
  changes: PgUpdateSetSource<typeof accountLogins>,
) => {
  const [login] = await withAccount(accountId, (tx) =>
    tx
      .update(accountLogins)
      .set({ ...changes, updatedAt: sql`now()` })
      .where(eq(accountLogins.accountId, accountId))
      .returning(),
  );

  if (!login) throw fail('UNAUTHORIZED', 'Sign in again');

  return login;
};

/** Ends every session of the login: a cookie is signed at the version before. */
export const nextVersion = { sessionVersion: sql`${accountLogins.sessionVersion} + 1` };

export interface Identity {
  method: string;
  subject: string;
}

/** Connects who the person is at a sign-in method; false when someone else has it. */
export const connectIdentity = async (
  tx: Transaction,
  accountId: string,
  email: string,
  { method, subject }: Identity,
) => {
  const [row] = await tx
    .insert(accountIdentities)
    .values({ id: newId(), accountId, method, subject, email })
    .onConflictDoNothing()
    .returning({ id: accountIdentities.id });

  return Boolean(row);
};

interface NewAccount {
  /** Proved: the person read a code there, or a service vouched for it. */
  email: string;
  fullName: string | null;
  passwordHash?: string | null;
  avatarUrl?: string | null;
  identity?: Identity | null;
}

/** An account for a person whose email is proved. 409 TAKEN when the email has one. */
export const createAccount = async (person: NewAccount) => {
  const { email, fullName, identity } = person;
  const accountId = newId();

  const login = await withSystem('create an account', async (tx) => {
    await tx.insert(accounts).values({
      id: accountId,
      fullName,
      ...(fullName ? splitFullName(fullName) : {}),
      avatarUrl: person.avatarUrl ?? null,
    });

    const [row] = await tx
      .insert(accountLogins)
      .values({
        accountId,
        email,
        passwordHash: person.passwordHash ?? null,
        emailVerifiedAt: sql`now()`,
      })
      .onConflictDoNothing()
      .returning();

    if (!row || (identity && !(await connectIdentity(tx, accountId, email, identity)))) {
      throw fail('TAKEN', 'You already have an account: sign in instead', { field: 'email' });
    }

    await recordAccountEvent(tx, accountId, 'account.created', {
      method: identity?.method ?? 'email',
    });

    return row;
  });

  await inTurn(extensions(), (extension) =>
    extension.accounts?.created?.({ id: accountId, email, fullName }),
  );

  return login;
};

/**
 * Whether a person with a proved email may have an account: an extension's word first, then
 * anyone while registration is open, else people some workspace has or invited.
 */
export const mayHaveAccount = async (email: string, method: string | null) => {
  if (await withSystem('setup status', (tx) => setupRequired(tx))) return false;

  const decided = await inTurn(extensions(), (extension) =>
    extension.accounts?.mayCreate?.({ email, method }),
  );

  return decided ?? (registrationOpen() || isKnownEmail(email));
};
