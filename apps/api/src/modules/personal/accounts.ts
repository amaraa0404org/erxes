import {
  accountIdentities,
  accounts,
  accountSessions,
  accountVerifications,
  newId,
  PASSWORD_IDENTITY,
  type Transaction,
  withSystem,
} from '@erxes/core-db';
import { and, eq, like, ne, type SQL, sql } from 'drizzle-orm';
import { fail, pgCode } from '~/http/errors';
import { hashPassword } from '~/lib/crypto';
import { auth } from './betterAuth';
import { accountCreated, namesOf } from './newAccounts';
import { familyId, familyOf } from './sessionFamily';

export const normalEmail = (email: string) => email.trim().toLowerCase();

/** The account an email signs in to, with its password's hash; undefined when it has none. */
export const accountByEmail = async (email: string) => {
  const [row] = await withSystem('find account by email', (tx) =>
    tx
      .select({
        id: accounts.id,
        email: accounts.email,
        emailVerified: accounts.emailVerified,
        passwordHash: accountIdentities.passwordHash,
      })
      .from(accounts)
      .leftJoin(
        accountIdentities,
        and(
          eq(accountIdentities.accountId, accounts.id),
          eq(accountIdentities.method, PASSWORD_IDENTITY),
        ),
      )
      .where(eq(accounts.email, email))
      .limit(1),
  );

  return row;
};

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

const storePassword = (
  tx: Transaction,
  accountId: string,
  passwordHash: string,
  updatedAt: SQL = sql`now()`,
) =>
  tx
    .insert(accountIdentities)
    .values({
      id: newId(),
      accountId,
      method: PASSWORD_IDENTITY,
      subject: accountId,
      passwordHash,
    })
    .onConflictDoUpdate({
      target: [accountIdentities.accountId, accountIdentities.method],
      set: { passwordHash, updatedAt },
    });

/** What stays signed in when the rest ends: this browser's sessions, or its pending second step. */
export interface Kept {
  sessionId?: string;
  token?: string;
  challenge?: string;
}

/** Of another browser than the session `where` finds; of any, when it is gone. */
const notIn = (where: SQL) => sql`${familyId} is distinct from ${familyOf(where)}`;

/** Signs the person out everywhere else, sign-ins waiting for their second step included. */
export const endOtherSessions = async (tx: Transaction, accountId: string, kept: Kept) => {
  await tx
    .delete(accountSessions)
    .where(
      and(
        eq(accountSessions.accountId, accountId),
        kept.sessionId ? notIn(sql`one.id = ${kept.sessionId}`) : undefined,
        kept.token ? notIn(sql`one.token = ${kept.token}`) : undefined,
      ),
    );
  await tx
    .delete(accountVerifications)
    .where(
      and(
        eq(accountVerifications.value, accountId),
        like(accountVerifications.identifier, '2fa-%'),
        kept.challenge ? ne(accountVerifications.identifier, kept.challenge) : undefined,
      ),
    );
};

/** A new password, which ends every other session. */
export const changePassword = async (accountId: string, password: string, kept: Kept) => {
  const passwordHash = await hashPassword(password);

  await withSystem('new account password', async (tx) => {
    await storePassword(tx, accountId, passwordHash);
    await endOtherSessions(tx, accountId, kept);
  });
};

/** Stores a password again as core hashes them now: it is as old as it was. Or a new account's first. */
export const keepPassword = async (accountId: string, password: string) => {
  const passwordHash = await hashPassword(password);

  await withSystem('store account password', (tx) =>
    storePassword(tx, accountId, passwordHash, sql`${accountIdentities.updatedAt}`),
  );
};

interface NewAccount {
  /** Proved: a service vouched for it, or its owner is installing this server. */
  email: string;
  fullName: string | null;
  passwordHash?: string | null;
  avatarUrl?: string | null;
  identity?: Identity | null;
}

const taken = () =>
  fail('TAKEN', 'You already have an account: sign in instead', { field: 'email' });

/** An account for a person whose email is proved without a code. 409 TAKEN when it has one. */
export const createAccount = async (person: NewAccount) => {
  const { email, identity, passwordHash } = person;
  const { fullName, ...parts } = namesOf(person.fullName);
  const { internalAdapter } = await auth.get().$context;

  const accountId = await withSystem('create an account', async (tx) => {
    const user = await internalAdapter.createUser(
      { ...parts, email, emailVerified: true, name: fullName ?? '', image: person.avatarUrl },
      { method: identity?.method ?? 'setup' },
    );

    if (identity && !(await connectIdentity(tx, user.id, email, identity))) throw taken();

    if (passwordHash) await storePassword(tx, user.id, passwordHash);

    return user.id;
  }).catch((error: unknown) => {
    throw pgCode(error) === '23505' ? taken() : error;
  });

  await accountCreated(accountId, identity?.method ?? null);

  return accountId;
};
