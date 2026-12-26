import type { coreContract } from '@erxes/core-contract';
import { withSystem } from '@erxes/core-db';
import type { InferContractRouterInputs } from '@orpc/contract';
import { endAccountSession, sessionHeaders } from '~/http/accountSession';
import { fail } from '~/http/errors';
import { personLimit } from '~/http/rateLimit';
import { type CoreContext, httpOf, unscoped } from '~/orpc';
import { changePassword, endOtherSessions, keepPassword } from './accounts';
import { recordPersonalEvent } from './activity';
import { auth } from './betterAuth';
import { answered } from './betterAuthErrors';
import { useAccountCode } from './codes';
import { namesOf } from './newAccounts';
import { profileOf, updateIdentity } from './profile';
import { changeFactor, setUpFactor, turnOnFactor } from './secondFactor';
import { personOf } from './session';
import { mayTake, suggestUsername } from './usernames';
import { endSession, listSessions } from './sessions';

type Inputs = InferContractRouterInputs<typeof coreContract>['personal'];

/** A new password, proved with the old one or with a code emailed to the person. */
const setPassword = async (context: CoreContext, input: Inputs['password']) => {
  const person = personOf(context);

  if (input.code) await useAccountCode(person.email, input.code);
  else {
    await answered(
      auth.get().api.verifyPassword({
        body: { password: input.currentPassword ?? '' },
        headers: sessionHeaders(httpOf(context).req),
      }),
    );
  }

  if (input.currentPassword === input.newPassword) {
    throw fail('SAME_PASSWORD', 'Choose a password different from the current one');
  }

  await changePassword(person.accountId, input.newPassword, { sessionId: person.sessionId });
  await recordPersonalEvent(person.accountId, 'account.password_changed', {
    method: input.code ? 'emailed code' : 'password',
  });
};

/** A new person says who they are, once: their code just proved the rest. */
const introduce = async (context: CoreContext, input: Inputs['introduce']) => {
  const person = personOf(context);
  const { fullName, hasPassword } = await profileOf(person);

  if (fullName) throw fail('NOT_ALLOWED', 'Change your name in Profile');

  await updateIdentity(person, {
    ...namesOf(input.fullName),
    username: input.username ?? (await suggestUsername(input.fullName)),
  });

  if (input.password && !hasPassword) await keepPassword(person.accountId, input.password);
};

/** Usernames asked about while typing one: 60 a minute. */
const countUsernames = personLimit('usernames', [{ windowSeconds: 60, max: 60 }]);

const api = unscoped.personal;

export const securityRoutes = {
  introduce: api.introduce.handler(async ({ context, input }) => {
    await introduce(context, input);

    return { ok: true as const };
  }),
  suggestUsername: api.suggestUsername.handler(async ({ context, input }) => {
    await countUsernames(personOf(context).accountId);

    return { username: await suggestUsername(input.fullName) };
  }),
  checkUsername: api.checkUsername.handler(async ({ context, input }) => {
    const { accountId } = personOf(context);

    await countUsernames(accountId);

    return { free: await mayTake(accountId, input.username) };
  }),
  password: api.password.handler(async ({ context, input }) => {
    await setPassword(context, input);

    return { ok: true as const };
  }),
  sessions: api.sessions.handler(({ context }) => listSessions(personOf(context))),
  endSession: api.endSession.handler(async ({ context, input }) => {
    await endSession(personOf(context), input.id);

    return { ok: true as const };
  }),
  endSessions: api.endSessions.handler(async ({ context }) => {
    const { accountId } = personOf(context);
    const { req, res } = httpOf(context);

    await withSystem('end account sessions', (tx) => endOtherSessions(tx, accountId, {}));
    await recordPersonalEvent(accountId, 'account.sessions_ended');
    await endAccountSession(req, res);

    return { ok: true as const };
  }),
  twoFactorSetup: api.twoFactorSetup.handler(({ context, input }) =>
    setUpFactor(context, input.password),
  ),
  twoFactorEnable: api.twoFactorEnable.handler(async ({ context, input }) => ({
    recoveryCodes: await turnOnFactor(context, input.code),
  })),
  twoFactorDisable: api.twoFactorDisable.handler(async ({ context, input }) => {
    await changeFactor(context, input, true);
    await recordPersonalEvent(personOf(context).accountId, 'account.two_factor_disabled');

    return { ok: true as const };
  }),
  twoFactorRecoveryCodes: api.twoFactorRecoveryCodes.handler(async ({ context, input }) => ({
    recoveryCodes: await changeFactor(context, input, false),
  })),
};
