import { passkey } from '@better-auth/passkey';
import {
  accountIdentities,
  accountPasskeys,
  accounts,
  accountSessions,
  accountTwoFactors,
  accountVerifications,
  newId,
  readAsSystem,
  type Transaction,
  withSystem,
} from '@erxes/core-db';
import type { BetterAuthOptions, BetterAuthPlugin } from 'better-auth';
import { betterAuth } from 'better-auth/minimal';
import type { DBAdapter } from 'better-auth/adapters';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { createAuthEndpoint } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { emailOTP } from 'better-auth/plugins/email-otp';
import { twoFactor } from 'better-auth/plugins/two-factor';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { config } from '~/config';
import { requestInfo } from '~/http/requestContext';
import { MAX_SESSION_SECONDS, RENEW_AFTER_SECONDS } from '~/http/session';
import { deriveKey, hashPassword, hmacSha256, sha256, verifyPassword } from '~/lib/crypto';
import { coreKey } from '~/lib/coreKey';
import { logger } from '~/logger';
import { newRecoveryCodes } from '../auth/twoFactor.service';
import { deliverCode } from './codeEmail';
import { accountCreated, newcomer } from './newAccounts';
import { ownApp } from './sessionFamily';

/**
 * Better Auth keeps people's accounts: their password, emailed codes, sessions and second factor.
 * Core calls it on the server only (`auth().api`); its own HTTP routes are not mounted, so
 * every way in goes through the contract, its limits and its cross-site check.
 */

export const CODE_MINUTES = 10;
const CODE_TRIES = 5;

const log = logger.child({ component: 'better auth' });

const tablesOf = (tx: Transaction, options: BetterAuthOptions) =>
  drizzleAdapter(tx, {
    provider: 'pg',
    schema: {
      user: accounts,
      session: accountSessions,
      account: accountIdentities,
      verification: accountVerifications,
      twoFactor: accountTwoFactors,
      passkey: accountPasskeys,
    },
  })(options);

/** A session and its person under Better Auth's names, as `tablesOf` answers them. */
const SESSION_WITH_PERSON = {
  id: accountSessions.id,
  userId: accountSessions.accountId,
  token: accountSessions.token,
  method: accountSessions.method,
  app: accountSessions.app,
  parentId: accountSessions.parentId,
  ipAddress: accountSessions.ipAddress,
  userAgent: accountSessions.userAgent,
  confirmedAt: accountSessions.confirmedAt,
  expiresAt: accountSessions.expiresAt,
  createdAt: accountSessions.createdAt,
  updatedAt: accountSessions.updatedAt,
  user: {
    id: accounts.id,
    name: accounts.fullName,
    firstName: accounts.firstName,
    lastName: accounts.lastName,
    email: accounts.email,
    emailVerified: accounts.emailVerified,
    twoFactorEnabled: accounts.twoFactorEnabled,
    image: accounts.avatarUrl,
    createdAt: accounts.createdAt,
    updatedAt: accounts.updatedAt,
  },
};

type FindOne = Parameters<DBAdapter['findOne']>[0];

/** The token when Better Auth asks who a session is: every call of a signed-in person starts so. */
const askedToken = ({ model, where, join, select }: FindOne) => {
  const [only, ...more] = where;

  if (model !== 'session' || !only || more.length || select || !join?.user) return null;

  const { field, value, operator = 'eq' } = only;

  return field === 'token' && operator === 'eq' && typeof value === 'string' ? value : null;
};

const SessionWithPerson = z.object({ token: z.string(), user: z.object({ id: z.string() }) });

/** The row as `T`, Better Auth's own name for what it asked for. */
const askedRow = <T>() => z.custom<T>((row) => SessionWithPerson.safeParse(row).success).nullable();

/** One statement in one trip, where Better Auth's own tables take a transaction of two. */
const sessionOf = async (token: string) => {
  const [row] = await readAsSystem('account sign-in', (tx) =>
    tx
      .select(SESSION_WITH_PERSON)
      .from(accountSessions)
      .innerJoin(accounts, eq(accounts.id, accountSessions.accountId))
      .where(eq(accountSessions.token, token))
      .limit(1),
  );

  return row ?? null;
};

/**
 * Better Auth's database. Sign-in happens before anyone's scope, so each of its calls is system
 * work in a transaction of its own, or in the one core has open.
 */
const database = (options: BetterAuthOptions): DBAdapter => {
  const inSystem = <T>(work: (tables: DBAdapter) => Promise<T>) =>
    withSystem('account sign-in', (tx) => work(tablesOf(tx, options)));

  return {
    id: 'core',
    create: (row) => inSystem((tables) => tables.create(row)),
    findOne: async <T>(query: FindOne) => {
      const token = askedToken(query);

      return token === null
        ? inSystem((tables) => tables.findOne<T>(query))
        : askedRow<T>().parse(await sessionOf(token));
    },
    findMany: (query) => inSystem((tables) => tables.findMany(query)),
    count: (query) => inSystem((tables) => tables.count(query)),
    update: (change) => inSystem((tables) => tables.update(change)),
    updateMany: (change) => inSystem((tables) => tables.updateMany(change)),
    delete: (query) => inSystem((tables) => tables.delete(query)),
    deleteMany: (query) => inSystem((tables) => tables.deleteMany(query)),
    consumeOne: (query) => inSystem((tables) => tables.consumeOne(query)),
    incrementOne: (change) => inSystem((tables) => tables.incrementOne(change)),
    transaction: (work) => inSystem(work),
  };
};

/** Each secret under a number made from itself, so what an older one sealed still opens. */
const secrets = () =>
  [config.auth.encryptionKey, ...config.auth.retiredEncryptionKeys].map((secret) => {
    const value = deriveKey(secret, 'better-auth').toString('hex');

    return { version: Number.parseInt(sha256(value).slice(0, 8), 16), value };
  });

/** Signs in an account whose person was proved elsewhere: by Google, or at first-run setup. */
const signInAs = {
  id: 'erxes-sign-in-as',
  endpoints: {
    signInAs: createAuthEndpoint(
      '/sign-in/account',
      { method: 'POST', body: z.object({ accountId: z.string() }) },
      async (ctx) => {
        const user = await ctx.context.internalAdapter.findUserById(ctx.body.accountId);

        if (!user) throw ctx.error('UNAUTHORIZED');

        const session = await ctx.context.internalAdapter.createSession(user.id);

        await setSessionCookie(ctx, { session, user });

        return ctx.json({ token: session.token, user: { id: user.id } });
      },
    ),
    /**
     * Goes on here with a session the person has at the sign-in server, or at erxes. Not under
     * `/sign-in/`: they did their second step there.
     */
    carryOn: createAuthEndpoint(
      '/carry-on',
      {
        method: 'POST',
        body: z.object({
          accountId: z.string(),
          method: z.string().nullable(),
          parentId: z.string().nullable(),
          startedAt: z.date(),
        }),
      },
      async (ctx) => {
        const { accountId, startedAt: createdAt, ...from } = ctx.body;
        const user = await ctx.context.internalAdapter.findUserById(accountId);

        if (!user) throw ctx.error('UNAUTHORIZED');

        const session = await ctx.context.internalAdapter.createSession(user.id, false, {
          ...from,
          createdAt,
        });

        await setSessionCookie(ctx, { session, user });

        return ctx.json({ id: session.id, token: session.token });
      },
    ),
  },
} satisfies BetterAuthPlugin;

const authenticator = () => {
  const plugin = twoFactor({
    issuer: 'erxes',
    // People without a password sign in with codes: their session is enough to start the setup.
    allowPasswordless: true,
    twoFactorCookieMaxAge: 300,
    schema: { twoFactor: { fields: { userId: 'accountId' } } },
    backupCodeOptions: { customBackupCodesGenerate: newRecoveryCodes },
  });

  return {
    ...plugin,
    // Better Auth asks for the second factor after a password only. Here every sign-in owes it.
    hooks: {
      after: plugin.hooks.after.map((hook) => ({
        ...hook,
        matcher: ({ path }: { path?: string }) => path?.startsWith('/sign-in/') ?? false,
      })),
    },
  };
};

/** They belong to this server's own host (`passkeyHost`), and always ask for the finger, face or PIN. */
const passkeys = () =>
  passkey({
    rpName: 'erxes',
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    advanced: { webAuthnChallengeCookie: 'passkey' },
    schema: {
      passkey: { fields: { userId: 'accountId', credentialID: 'credentialId' } },
    },
  });

/** How long a session lasts from its last use. */
export const sessionExpiry = () => new Date(Date.now() + config.auth.sessionHours * 3_600_000);

/** What a new session starts with, besides whose it is. */
const startOfSession = () => {
  const { ip, userAgent } = requestInfo();

  return { ipAddress: ip, userAgent, app: ownApp(), expiresAt: sessionExpiry() };
};

const text = { type: 'string', required: false, input: false } as const;

/** What core keeps of a session besides Better Auth's own, and how long one lasts. */
const sessions = () =>
  ({
    fields: { userId: 'accountId' },
    additionalFields: {
      method: text,
      app: text,
      parentId: text,
      confirmedAt: { type: 'date', required: false, input: false },
    },
    // What needs a fresh session here asks to `confirm` first.
    freshAge: 0,
    // The sign-in server's cookie waits while people work in erxes, which keeps its session alive.
    expiresIn: config.signInServer.home ? MAX_SESSION_SECONDS : config.auth.sessionHours * 3600,
    updateAge: RENEW_AFTER_SECONDS,
  }) satisfies BetterAuthOptions['session'];

const makeAuth = () =>
  betterAuth({
    appName: 'erxes',
    baseURL: config.app.url,
    secrets: secrets(),
    telemetry: { enabled: false },
    logger: {
      level: 'warn',
      log: (level, message, ...details) => log[level]({ details }, message),
    },
    // Core's own limits run first (`limit.signIn`).
    rateLimit: { enabled: false },
    database,
    user: {
      fields: { name: 'fullName', image: 'avatarUrl' },
      additionalFields: { firstName: text, lastName: text },
    },
    session: sessions(),
    account: {
      fields: {
        userId: 'accountId',
        providerId: 'method',
        accountId: 'subject',
        password: 'passwordHash',
      },
      additionalFields: { email: text },
    },
    emailAndPassword: {
      enabled: config.auth.signIn.password,
      disableSignUp: true,
      // An account moved here is let in, with what it came with (`provenEmail.ts`).
      requireEmailVerification: false,
      password: {
        hash: hashPassword,
        verify: ({ hash, password }) => verifyPassword(password, hash),
      },
    },
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: CODE_MINUTES * 60,
        allowedAttempts: CODE_TRIES,
        // Keyed: a leaked table doesn't give the codes away.
        storeOTP: {
          hash: (code) => Promise.resolve(hmacSha256(coreKey('account-code'), code, 'hex')),
        },
        sendVerificationOTP: ({ email, otp }) => deliverCode(email, otp, CODE_MINUTES),
      }),
      authenticator(),
      passkeys(),
      signInAs,
    ],
    databaseHooks: {
      user: {
        create: {
          // Only an emailed code makes an account by itself (`createAccount` checks its own).
          before: async ({ email }, ctx) =>
            ctx?.path === '/sign-in/email-otp' ? { data: await newcomer(email) } : undefined,
          after: async (user, ctx) => {
            if (ctx?.path === '/sign-in/email-otp') await accountCreated(user.id, null);
          },
        },
      },
      session: {
        create: {
          before: () => Promise.resolve({ data: startOfSession() }),
        },
      },
    },
    advanced: {
      useSecureCookies: false,
      defaultCookieAttributes: { secure: config.app.url.startsWith('https:') },
      cookiePrefix: 'erxes',
      cookies: { session_token: { name: config.auth.accountCookie } },
      database: { generateId: () => newId() },
    },
  });

let made: ReturnType<typeof makeAuth> | null = null;

/**
 * Better Auth on core's tables. It prepares itself as it is made, and every call waits for that: one
 * is kept once it is ready, so no request waits for what another one began.
 */
export const auth = () => {
  if (made) return made;

  const next = makeAuth();

  const keep = async () => {
    await next.$context;
    made = next;
  };

  // Whoever calls it hears why.
  keep().catch(() => undefined);

  return next;
};
