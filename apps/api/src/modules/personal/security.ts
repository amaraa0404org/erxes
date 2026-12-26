import type { coreContract } from '@erxes/core-contract';
import { withSystem } from '@erxes/core-db';
import type { InferContractRouterInputs } from '@orpc/contract';
import { fail } from '~/http/errors';
import { personLimit } from '~/http/rateLimit';
import { verifyPassword } from '~/lib/crypto';
import { type CoreContext, unscoped } from '~/orpc';
import { accountByEmail, changePassword, endOtherSessions, keepPassword } from './accounts';
import { listActivity, recordPersonalEvent } from './activity';
import { sendAccountCode } from './codes';
import { confirmPerson, isConfirmed, protectionOf, requireConfirmed } from './confirm';
import { connectedMethods, disconnectMethod } from './connectedMethods';
import { namesOf } from './newAccounts';
import { listAuthorizedApps, revokeAuthorizedApp } from './oauthApps';
import {
  addPasskey,
  askOwnPasskey,
  confirmWithPasskey,
  removePasskey,
  renamePasskey,
  setUpPasskey,
} from './passkeys';
import { profileOf, updateIdentity } from './profile';
import {
  countRecoveryCodes,
  renewRecoveryCodes,
  setUpFactor,
  turnOffFactor,
  turnOnFactor,
} from './secondFactor';
import { type Person, personOf } from './session';
import { endSession, listSessions } from './sessions';
import { mayTake, suggestUsername } from './usernames';

type Inputs = InferContractRouterInputs<typeof coreContract>['personal'];

/** How the account is protected, as the page shows it. */
const securityOf = async (person: Person) => {
  const [{ profile, passkeys, ways }, methods] = await Promise.all([
    protectionOf(person),
    connectedMethods(person.accountId),
  ]);

  return {
    email: profile.email,
    password: { set: profile.hasPassword, changedAt: profile.passwordChangedAt },
    twoFactor: {
      on: profile.twoFactorEnabled,
      recoveryCodes: profile.twoFactorEnabled ? await countRecoveryCodes(person.accountId) : null,
    },
    passkeys,
    methods,
    confirm: { done: isConfirmed(person, ways), ways },
  };
};

/** A first password, or another one: every other session ends. */
const setPassword = async ({ accountId, email, sessionId }: Person, newPassword: string) => {
  const account = await accountByEmail(email);

  if (await verifyPassword(newPassword, account?.passwordHash ?? null)) {
    throw fail('SAME_PASSWORD', 'Choose a password different from the current one');
  }

  await changePassword(accountId, newPassword, { sessionId });
  await recordPersonalEvent(accountId, 'account.password_changed');
};

const endOthers = async ({ accountId, sessionId }: Person) => {
  await withSystem('end account sessions', (tx) => endOtherSessions(tx, accountId, { sessionId }));
  await recordPersonalEvent(accountId, 'account.sessions_ended');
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

const done = async (work: Promise<unknown>) => {
  await work;

  return { ok: true as const };
};

/** Runs `work` for the person at this browser once they confirmed it is them. */
const confirmed = async <T>(context: CoreContext, work: (person: Person) => Promise<T>) => {
  const person = personOf(context);

  await requireConfirmed(person);

  return work(person);
};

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
  security: api.security.handler(({ context }) => securityOf(personOf(context))),
  confirm: api.confirm.handler(({ context, input }) => done(confirmPerson(context, input))),
  sendConfirmCode: api.sendConfirmCode.handler(({ context }) =>
    done(sendAccountCode(personOf(context).email)),
  ),
  passkeyConfirmStart: api.passkeyConfirmStart.handler(({ context }) => askOwnPasskey(context)),
  confirmWithPasskey: api.confirmWithPasskey.handler(({ context, input }) =>
    done(confirmWithPasskey(context, input)),
  ),
  passkeySetup: api.passkeySetup.handler(({ context }) =>
    confirmed(context, (person) => setUpPasskey(context, person)),
  ),
  addPasskey: api.addPasskey.handler(({ context, input }) =>
    confirmed(context, (person) => addPasskey(context, person, input)),
  ),
  renamePasskey: api.renamePasskey.handler(({ context, input }) =>
    done(renamePasskey(personOf(context), input)),
  ),
  removePasskey: api.removePasskey.handler(({ context, input }) =>
    done(confirmed(context, (person) => removePasskey(person, input.id))),
  ),
  changePassword: api.changePassword.handler(({ context, input }) =>
    done(confirmed(context, (person) => setPassword(person, input.newPassword))),
  ),
  twoFactorSetup: api.twoFactorSetup.handler(({ context }) => confirmed(context, setUpFactor)),
  twoFactorEnable: api.twoFactorEnable.handler(({ context, input }) =>
    confirmed(context, async () => ({ recoveryCodes: await turnOnFactor(context, input.code) })),
  ),
  twoFactorDisable: api.twoFactorDisable.handler(({ context }) =>
    done(confirmed(context, turnOffFactor)),
  ),
  twoFactorRecoveryCodes: api.twoFactorRecoveryCodes.handler(({ context }) =>
    confirmed(context, async (person) => ({ recoveryCodes: await renewRecoveryCodes(person) })),
  ),
  disconnectMethod: api.disconnectMethod.handler(({ context, input }) =>
    done(confirmed(context, (person) => disconnectMethod(person, input.method))),
  ),
  sessions: api.sessions.handler(({ context }) => listSessions(personOf(context))),
  endSession: api.endSession.handler(({ context, input }) =>
    done(confirmed(context, (person) => endSession(person, input.id))),
  ),
  signOutOthers: api.signOutOthers.handler(({ context }) => done(confirmed(context, endOthers))),
  activity: api.activity.handler(({ context }) => listActivity(personOf(context).accountId)),
  authorizedApps: api.authorizedApps.handler(({ context }) =>
    listAuthorizedApps(personOf(context)),
  ),
  revokeApp: api.revokeApp.handler(({ context, input }) =>
    done(revokeAuthorizedApp(personOf(context), input.familyId)),
  ),
};
