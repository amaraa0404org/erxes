import type { coreContract } from '@erxes/core-contract';
import { accountEvents, users, withAccount, withOrg } from '@erxes/core-db';
import type { InferContractRouterInputs } from '@orpc/contract';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { methodClaiming } from '~/extensions/extensions';
import { fail } from '~/http/errors';
import { hashPassword, isCurrentPasswordHash, verifyPassword } from '~/lib/crypto';
import { signJwt, verifyJwt } from '~/lib/signing';
import type { CoreContext } from '~/orpc';
import { invalidCredentials, matchAccounts } from '../auth/signInAccounts';
import { invalidLink } from '../auth/tokens.service';
import { lockedOut } from '../auth/twoFactor.service';
import {
  createAccount,
  type Login,
  loginByEmail,
  mayHaveAccount,
  nextVersion,
  normalEmail,
  updateLogin,
} from './accounts';
import { recordPersonalEvent } from './activity';
import { sendAccountCode, useAccountCode } from './codes';
import { enter } from './enter';
import { invitationsFor } from './invitationList';
import { membersWithEmail } from './membership';

type Inputs = InferContractRouterInputs<typeof coreContract>['personal'];

const PROOF = { typ: 'erxes-account-proof+jwt', audience: 'erxes-account' };
const TICKET = { typ: 'erxes-account-ticket+jwt', audience: 'erxes-account' };

/** Whose password was right before the email was proved: the account's, or a member's. */
const Proof = z.object({
  email: z.string(),
  account: z.string().optional(),
  member: z.object({ org: z.string(), user: z.string() }).optional(),
  sv: z.int(),
});

const Ticket = z.object({
  email: z.string(),
  fullName: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  identity: z.object({ method: z.string(), subject: z.string() }).nullable(),
});

/** Where the browser goes when this email signs in elsewhere, or null. */
export const elsewhere = async (email: string) => {
  const method = await methodClaiming(normalEmail(email));

  return method?.kind === 'redirect'
    ? { redirect: `/core/v1/sign-in/${method.id}?email=${encodeURIComponent(email)}` }
    : null;
};

const refuseClaimed = async (email: string) => {
  if (await methodClaiming(email)) {
    throw fail('SIGN_IN_UNAVAILABLE', "This email signs in through its company's own sign-in");
  }
};

export const startWithCode = async (email: string) => {
  const redirect = await elsewhere(email);

  if (redirect) return redirect;

  await sendAccountCode(email);

  return { ok: true as const };
};

/** 10 wrong passwords in 15 minutes stop password sign-in; an emailed code still works. */
const assertNotLocked = async (accountId: string) => {
  const [recent] = await withAccount(accountId, (tx) =>
    tx
      .select({ failures: sql<number>`count(*)::int` })
      .from(accountEvents)
      .where(
        and(
          eq(accountEvents.action, 'account.sign_in_failed'),
          sql`${accountEvents.createdAt} > now() - interval '15 minutes'`,
        ),
      ),
  );

  if ((recent?.failures ?? 0) >= 10) throw lockedOut();
};

const checkPassword = async (login: Login, password: string) => {
  await assertNotLocked(login.accountId);

  if (!(await verifyPassword(password, login.passwordHash))) {
    await recordPersonalEvent(login.accountId, 'account.sign_in_failed', { method: 'password' });

    throw invalidCredentials();
  }

  // An older format (one moved from another erxes) is kept as argon2id from now on.
  if (login.passwordHash && !isCurrentPasswordHash(login.passwordHash)) {
    return updateLogin(login.accountId, { passwordHash: await hashPassword(password) });
  }

  return login;
};

const confirmEmail = async (proof: z.infer<typeof Proof>) => {
  await sendAccountCode(proof.email);

  return {
    confirmEmail: true as const,
    proof: await signJwt(proof, { ...PROOF, expiresInSeconds: 1800 }),
  };
};

/**
 * Signs a person in with a password: their account's, or, while they have none, the one a
 * workspace knows them by. An email nobody proved yet gets a code first: a password someone set
 * for an address says nothing about who reads it.
 */
export const signInWithPassword = async (
  context: CoreContext,
  input: { email: string; password: string },
) => {
  const email = normalEmail(input.email);
  const known = await loginByEmail(email);

  if (!known) {
    const [match] = await matchAccounts(email, input.password);

    if (!match) throw invalidCredentials();

    const { orgId: org, id: user, sessionVersion: sv } = match.user;

    return confirmEmail({ email, member: { org, user }, sv });
  }

  const login = await checkPassword(known, input.password);

  return login.emailVerifiedAt
    ? enter(context, login, { method: null, how: 'password' })
    : confirmEmail({ email, account: login.accountId, sv: login.sessionVersion });
};

/** The password a proof kept: right a moment ago, and unchanged since. */
const provenHash = async (email: string, token: string | undefined, login: Login | undefined) => {
  const proof = token && (await verifyJwt(token, Proof, PROOF).catch(() => null));

  if (!proof || proof.email !== email) return null;

  if (login) {
    return proof.account === login.accountId && proof.sv === login.sessionVersion
      ? login.passwordHash
      : null;
  }

  const { member } = proof;

  if (!member) return null;

  const [row] = await withOrg(member.org, (tx) =>
    tx
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(and(eq(users.id, member.user), eq(users.sessionVersion, proof.sv)))
      .limit(1),
  );

  return row?.passwordHash ?? null;
};

/**
 * An account whose email is proved now. Before that anyone could have made it, so only a password
 * proved together with the email stays; any other, and its second factor, goes.
 */
export const proveEmail = (login: Login, passwordHash: string | null) =>
  updateLogin(login.accountId, {
    ...nextVersion,
    emailVerifiedAt: sql`now()`,
    passwordHash,
    factor: null,
  });

type Newcomer = z.infer<typeof Ticket>;

const ticketFor = async (person: Newcomer) => ({
  ticket: await signJwt({ ...person }, { ...TICKET, expiresInSeconds: 1800 }),
  email: person.email,
  fullName: person.fullName,
  invitations: await invitationsFor(person.email),
});

/**
 * A person with a proved email and no account: someone a workspace has is let in with the name
 * it knows; anyone else who may join gets a ticket to finish signing up.
 */
export const welcomeNewcomer = async (person: Newcomer, passwordHash: string | null) => {
  if (!(await mayHaveAccount(person.email, person.identity?.method ?? null))) {
    throw fail(
      'NOT_ENABLED',
      `No account uses ${person.email}, and new accounts are by invitation here. Ask a workspace's admin to invite you.`,
    );
  }

  const [member] = await membersWithEmail(person.email);

  if (!member) return ticketFor(person);

  return createAccount({
    ...person,
    fullName: person.fullName ?? member.fullName,
    passwordHash,
  });
};

export const isLogin = (value: Login | Awaited<ReturnType<typeof ticketFor>>): value is Login =>
  'accountId' in value;

/** The emailed code was typed: signs in, replaces a forgotten password, or starts signing up. */
export const verifyCode = async (context: CoreContext, input: Inputs['verify']) => {
  const { email } = input;

  await refuseClaimed(email);
  await useAccountCode(email, input.code);

  const known = await loginByEmail(email);
  const chosen = input.newPassword ? await hashPassword(input.newPassword) : null;
  const kept = chosen ?? (await provenHash(email, input.proof, known));

  if (known) {
    const proved = known.emailVerifiedAt ? known : await proveEmail(known, kept);

    // The mailbox stands in for the old password, never for the second factor.
    const login =
      chosen && known.emailVerifiedAt
        ? await updateLogin(known.accountId, { ...nextVersion, passwordHash: chosen })
        : proved;

    if (chosen) {
      await recordPersonalEvent(login.accountId, 'account.password_changed', {
        method: 'emailed code',
      });
    }

    return enter(context, login, { method: null, how: 'emailed code' });
  }

  const outcome = await welcomeNewcomer(
    { email, fullName: null, avatarUrl: null, identity: null },
    kept,
  );

  return isLogin(outcome)
    ? enter(context, outcome, { method: null, how: 'emailed code' })
    : outcome;
};

const openTicket = async (token: string) => {
  const person = await verifyJwt(token, Ticket, TICKET).catch(() => null);

  // Used: the account exists now.
  if (!person || (await loginByEmail(person.email))) throw invalidLink();

  return person;
};

export const readTicket = async (token: string) => ticketFor(await openTicket(token));

export const register = async (context: CoreContext, input: Inputs['register']) => {
  const person = await openTicket(input.ticket);

  if (!(await mayHaveAccount(person.email, person.identity?.method ?? null))) {
    throw fail('NOT_ENABLED', 'New accounts are by invitation here');
  }

  const login = await createAccount({
    ...person,
    fullName: input.fullName,
    passwordHash: input.password ? await hashPassword(input.password) : null,
  });

  await enter(context, login, {
    method: person.identity?.method ?? null,
    how: person.identity?.method ?? 'emailed code',
  });

  return { ok: true as const };
};
