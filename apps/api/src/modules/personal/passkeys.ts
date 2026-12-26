import { getAuthenticatorName } from '@better-auth/passkey';
import type { coreContract } from '@erxes/core-contract';
import { accountPasskeys, accountSessions, withAccount } from '@erxes/core-db';
import { PASSKEY_TRANSPORTS } from '@erxes/core-db/enums';
import type { InferContractRouterInputs } from '@orpc/contract';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { sessionHeaders } from '~/http/accountSession';
import { fail, notFound } from '~/http/errors';
import { personLimit } from '~/http/rateLimit';
import { signJwt, verifyJwt } from '~/lib/signing';
import { type CoreContext, httpOf } from '~/orpc';
import { countConfirming } from '../auth/confirmation';
import { recordAccountEvent } from './activity';
import { auth } from './betterAuth';
import { answered, questionOver, wrongPasskey } from './betterAuthErrors';
import { keepConfirmed } from './confirm';
import { open, signedCookie, tokenIn } from './enter';
import { ownerOfPasskey, passkeyHost } from './passkeyRows';
import { tellOfPasskey } from './securityEmail';
import { type Person, personOf } from './session';
import { refuseClaimed } from './signIn';

type Inputs = InferContractRouterInputs<typeof coreContract>['personal'];

/** What a question to the person's device is for: one asked for one thing answers no other. */
type Purpose = 'sign-in' | 'confirm' | 'add';

const QUESTION = { typ: 'erxes-passkey+jwt', audience: 'erxes-account' };

const Question = z.object({
  sub: z.string(),
  /** Better Auth's cookie for the question, as it signed it. Its answer uses it up. */
  cookie: z.string(),
});

const cookieName = async () => (await auth.get().$context).createAuthCookie('passkey').name;

/** Signed in, a question is one session's: nobody else's answer to it counts. */
const subjectOf = (purpose: Purpose, person?: Person) =>
  person ? `${purpose}:${person.sessionId}` : purpose;

/** The question Better Auth asked, as the browser gets it: with a token in place of its cookie. */
const asQuestion = async <T>(
  { headers, response }: { headers: Headers; response: T },
  purpose: Purpose,
  person?: Person,
) => ({
  options: response,
  challenge: await signJwt(
    { cookie: signedCookie(headers, await cookieName()).cookie },
    { ...QUESTION, subject: subjectOf(purpose, person), expiresInSeconds: 300 },
  ),
});

/** The cookie of the question an answer is to. */
const questionOf = async (challenge: string, purpose: Purpose, person?: Person) => {
  const asked = await verifyJwt(challenge, Question, QUESTION).catch(() => null);

  if (asked?.sub !== subjectOf(purpose, person)) throw questionOver();

  return `${await cookieName()}=${asked.cookie}`;
};

const assertPasskeys = () => {
  if (!passkeyHost())
    throw fail('SIGN_IN_UNAVAILABLE', "This server doesn't sign in with passkeys");
};

/** Asks for whichever passkey the browser has for this host: whose it is, only the answer tells. */
export const askPasskey = async () => {
  assertPasskeys();

  const { api } = auth.get();

  return asQuestion(
    await api.generatePasskeyAuthenticationOptions({ headers: new Headers(), returnHeaders: true }),
    'sign-in',
  );
};

/** Checks what the device signed. Better Auth starts a session of the passkey's owner with it. */
const check = async (cookie: string, answer: Inputs['signInWithPasskey']['answer']) => {
  const { headers, response } = await answered(
    auth.get().api.verifyPasskeyAuthentication({
      body: { response: { ...answer, clientExtensionResults: {} } },
      headers: new Headers({ cookie }),
      returnHeaders: true,
    }),
  );

  const accountId = response.user.id;

  await withAccount(accountId, (tx) =>
    tx
      .update(accountPasskeys)
      .set({ lastUsedAt: sql`now()` })
      .where(eq(accountPasskeys.credentialId, answer.id)),
  );

  return { headers, accountId, token: tokenIn(headers) };
};

/** The device asked for a finger, a face or a PIN: that is both steps, so no code follows. */
export const signInWithPasskey = async (
  context: CoreContext,
  { challenge, answer }: Inputs['signInWithPasskey'],
) => {
  assertPasskeys();

  const cookie = await questionOf(challenge, 'sign-in');
  const owner = await ownerOfPasskey(answer.id);

  if (owner) await refuseClaimed(owner.email);

  return open(context, await check(cookie, answer), { method: null, how: 'passkey' });
};

/** Asks for one of the person's own passkeys. */
export const askOwnPasskey = async (context: CoreContext) => {
  assertPasskeys();

  return asQuestion(
    await auth.get().api.generatePasskeyAuthenticationOptions({
      headers: sessionHeaders(httpOf(context).req),
      returnHeaders: true,
    }),
    'confirm',
    personOf(context),
  );
};

export const confirmWithPasskey = async (
  context: CoreContext,
  { challenge, answer }: Inputs['confirmWithPasskey'],
) => {
  assertPasskeys();

  const person = personOf(context);

  await countConfirming(person.accountId);

  const cookie = await questionOf(challenge, 'confirm', person);

  if ((await ownerOfPasskey(answer.id))?.accountId !== person.accountId) throw wrongPasskey();

  const { token } = await check(cookie, answer);

  // This browser has a session already.
  await withAccount(person.accountId, (tx) =>
    tx.delete(accountSessions).where(eq(accountSessions.token, token)),
  );
  await keepConfirmed(person);
};

const countAdding = personLimit('passkeys', [{ windowSeconds: 3600, max: 20 }]);

/** What a new passkey is made with. Confirmed already, as the calls below. */
export const setUpPasskey = async (context: CoreContext, person: Person) => {
  assertPasskeys();
  await countAdding(person.accountId);

  return asQuestion(
    await answered(
      auth.get().api.generatePasskeyRegistrationOptions({
        headers: sessionHeaders(httpOf(context).req),
        returnHeaders: true,
      }),
    ),
    'add',
    person,
  );
};

const isTransport = (name: string) => PASSKEY_TRANSPORTS.some((known) => known === name);

export const addPasskey = async (
  context: CoreContext,
  person: Person,
  { challenge, name, answer }: Inputs['addPasskey'],
) => {
  assertPasskeys();

  const cookie = await questionOf(challenge, 'add', person);
  const session = sessionHeaders(httpOf(context).req).get('cookie');
  const transports = answer.response.transports?.filter(isTransport);

  const made = await answered(
    auth.get().api.verifyPasskeyRegistration({
      body: { name, response: { ...answer, response: { ...answer.response, transports } } },
      headers: new Headers({ cookie: `${session}; ${cookie}` }),
    }),
  );

  const [passkey] = await withAccount(person.accountId, async (tx) => {
    const rows = await tx
      .update(accountPasskeys)
      // A password manager says which one it is; a phone or a computer doesn't.
      .set({ name: getAuthenticatorName(made.aaguid) ?? name })
      .where(eq(accountPasskeys.id, made.id))
      .returning();

    await recordAccountEvent(tx, person.accountId, 'account.passkey_added', {
      name: rows[0]?.name,
    });

    return rows;
  });

  if (!passkey) throw new Error('a passkey was added that is not there');

  await tellOfPasskey(person.email, 'added', passkey.name);

  return passkey;
};

const notMine = () => notFound('Passkey');

export const renamePasskey = async (person: Person, { id, name }: Inputs['renamePasskey']) => {
  const renamed = await withAccount(person.accountId, (tx) =>
    tx
      .update(accountPasskeys)
      .set({ name })
      .where(eq(accountPasskeys.id, id))
      .returning({ id: accountPasskeys.id }),
  );

  if (!renamed.length) throw notMine();
};

export const removePasskey = async (person: Person, id: string) => {
  const removed = await withAccount(person.accountId, async (tx) => {
    const [row] = await tx
      .delete(accountPasskeys)
      .where(eq(accountPasskeys.id, id))
      .returning({ name: accountPasskeys.name });

    if (!row) throw notMine();

    await recordAccountEvent(tx, person.accountId, 'account.passkey_removed', row);

    return row;
  });

  await tellOfPasskey(person.email, 'removed', removed.name);
};
