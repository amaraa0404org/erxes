import type { coreContract } from '@erxes/core-contract';
import type { InferContractRouterInputs } from '@orpc/contract';
import { accountLogins, accounts, newId, users, withAccount, withSystem } from '@erxes/core-db';
import { and, eq, gt, sql } from 'drizzle-orm';
import { createTransport } from 'nodemailer';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { hashPassword, randomToken, sha256, verifyPassword } from '~/lib/crypto';
import { logger } from '~/logger';
import { invalidLink } from '../auth/tokens.service';
import { loggedEmails } from '../email/email';
import { setupRequired } from '../setup/setup.service';
import { recordPersonalEvent } from './activity';
import { readLogin, registrationOpen } from './session';

export const register = async (
  input: InferContractRouterInputs<typeof coreContract>['personal']['register'],
) => {
  if (!registrationOpen()) throw fail('NOT_ENABLED', 'Registration is closed');
  const passwordHash = await hashPassword(input.password);
  const accountId = newId();

  return withSystem('register a person', async (tx) => {
    if (await setupRequired(tx)) throw fail('NOT_ENABLED', 'Complete installation first');

    const [existing] = await tx
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          sql`lower(${users.email})=${input.email}`,
          eq(users.canSignIn, true),
          eq(users.status, 'active'),
        ),
      )
      .limit(1);

    if (existing)
      throw fail('TAKEN', 'Sign in with your existing account or recover your password', {
        field: 'email',
      });
    await tx.insert(accounts).values({ id: accountId, fullName: input.fullName });

    const [login] = await tx
      .insert(accountLogins)
      .values({ accountId, email: input.email, passwordHash })
      .onConflictDoNothing()
      .returning();

    if (!login)
      throw fail('TAKEN', 'Sign in with your existing account or recover your password', {
        field: 'email',
      });

    return login;
  });
};

export const personalLogin = async (
  input: InferContractRouterInputs<typeof coreContract>['auth']['signIn'],
) => {
  if (!config.auth.multiOrg || input.organizationId || input.subdomain) return null;

  const [login] = await withSystem('identify personal login', (tx) =>
    tx
      .select()
      .from(accountLogins)
      .where(eq(accountLogins.email, input.email.trim().toLowerCase()))
      .limit(1),
  );

  if (!login) return null;

  if (!(await verifyPassword(input.password, login.passwordHash))) {
    await recordPersonalEvent(login.accountId, 'account.sign_in_failed', { method: 'password' });

    return null;
  }

  return login;
};

export const proveLogin = async (
  person: { accountId: string; version: number },
  password: string,
) => {
  const login = await readLogin(person.accountId, person.version);

  if (!(await verifyPassword(password, login.passwordHash)))
    throw fail('WRONG_PASSWORD', 'Check your current password');
};

const changed = async (password: string) => ({
  passwordHash: await hashPassword(password),
  resetHash: null,
  resetExpires: null,
  updatedAt: sql`now()`,
  sessionVersion: sql`${accountLogins.sessionVersion}+1`,
});

export const replacePassword = async (
  person: { accountId: string; version: number },
  current: string,
  password: string,
) => {
  await proveLogin(person, current);

  if (password === current) throw fail('SAME_PASSWORD', 'Choose a different password');
  const values = await changed(password);

  const [row] = await withAccount(person.accountId, (tx) =>
    tx
      .update(accountLogins)
      .set(values)
      .where(eq(accountLogins.sessionVersion, person.version))
      .returning(),
  );

  if (!row) throw fail('UNAUTHORIZED', 'Sign in again');

  await recordPersonalEvent(person.accountId, 'account.password_changed', { method: 'password' });

  return row;
};

export const recoverAccount = async (email: string) => {
  const token = randomToken(32);

  const [row] = await withSystem('issue personal recovery', (tx) =>
    tx
      .update(accountLogins)
      .set({ resetHash: sha256(token), resetExpires: sql`now()+interval '30 minutes'` })
      .where(
        and(
          eq(accountLogins.email, email),
          sql`(${accountLogins.resetExpires} is null or ${accountLogins.resetExpires} < now()+interval '29 minutes')`,
        ),
      )
      .returning({ accountId: accountLogins.accountId }),
  );

  if (!row) {
    // A throttled account request must not fall through to member reset mail.
    const [existing] = await withSystem('check personal recovery', (tx) =>
      tx
        .select({ id: accountLogins.accountId })
        .from(accountLogins)
        .where(eq(accountLogins.email, email))
        .limit(1),
    );

    return Boolean(existing);
  }

  const link = new URL('/reset-password', config.app.url);
  link.searchParams.set('token', token);
  link.searchParams.set('account', '1');

  const mail = {
    to: email,
    subject: 'Reset your erxes account password',
    text: 'Choose a new password within 30 minutes. ' + link.href,
    html: '<a href="' + link.href + '">Reset my erxes password</a> within 30 minutes.',
  };

  if (config.email.driver === 'log') {
    loggedEmails.push(mail);

    return true;
  }

  if (!config.email.smtpUrl) return true;
  await createTransport(config.email.smtpUrl)
    .sendMail({ ...mail, from: config.email.from })
    .catch(() => logger.warn({ component: 'personal' }, 'Account recovery delivery failed'));

  return true;
};

export const resetAccount = async (token: string, password: string) => {
  if (!config.auth.multiOrg) throw invalidLink();
  const values = await changed(password);

  const [row] = await withSystem('redeem personal recovery', (tx) =>
    tx
      .update(accountLogins)
      .set(values)
      .where(
        and(eq(accountLogins.resetHash, sha256(token)), gt(accountLogins.resetExpires, sql`now()`)),
      )
      .returning(),
  );

  if (!row) throw invalidLink();

  await recordPersonalEvent(row.accountId, 'account.password_changed', { method: 'recovery' });

  return row;
};
