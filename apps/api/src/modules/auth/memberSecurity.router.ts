import { caller, db, requestOrgId, withOrg } from '@erxes/core-db';
import { type CoreContext, httpOf, unscoped } from '~/orpc';
import { changeOwnPassword, signOutEverywhere } from './account.service';
import {
  confirmed,
  confirmMember,
  forgetMemberConfirmed,
  memberActivity,
  memberSecurity,
  sessionOf,
} from './memberSecurity';
import { startMemberSession } from './memberSession';
import {
  disableTwoFactor,
  enableTwoFactor,
  regenerateRecoveryCodes,
  setupTwoFactor,
} from './twoFactor.service';

/**
 * After a change that ends the member's other sessions, this browser stays signed in: its cookie
 * is renewed. Bearer callers get a fresh token at their next sign-in.
 */
const keepThisBrowser = async (context: CoreContext) => {
  const { req } = httpOf(context);

  if (req.headers.authorization || req.sessionVersion === undefined) return;

  await startMemberSession(context, caller('user').userId, requestOrgId(), req.sessionId);
};

const done = async (work: Promise<unknown>) => {
  await work;

  return { ok: true as const };
};

const api = unscoped.auth;

/**
 * How a member signs in, where the account is the member's (a server with one workspace, or an
 * organisation's own app). A person's own account is `personal.*`.
 */
export const memberSecurityRoutes = {
  security: api.security.handler(({ context }) => memberSecurity(context)),
  confirm: api.confirm.handler(({ context, input }) => done(confirmMember(context, input))),
  changePassword: api.changePassword.handler(async ({ context, input }) => {
    await confirmed(context, () => changeOwnPassword(input.newPassword));
    await keepThisBrowser(context);

    return { ok: true as const };
  }),
  twoFactorSetup: api.twoFactorSetup.handler(({ context }) =>
    confirmed(context, () => setupTwoFactor(db())),
  ),
  twoFactorEnable: api.twoFactorEnable.handler(async ({ context, input }) => {
    const result = await confirmed(context, () => enableTwoFactor(db(), input.code));
    const session = sessionOf(context);

    // They confirmed without the second step, which is asked for from now on.
    if (session) await forgetMemberConfirmed(session);

    await keepThisBrowser(context);

    return result;
  }),
  twoFactorDisable: api.twoFactorDisable.handler(({ context }) =>
    done(confirmed(context, () => disableTwoFactor(db()))),
  ),
  twoFactorRecoveryCodes: api.twoFactorRecoveryCodes.handler(({ context }) =>
    confirmed(context, () => regenerateRecoveryCodes(db())),
  ),
  signOutOthers: api.signOutOthers.handler(async ({ context }) => {
    await confirmed(context, signOutEverywhere);
    await keepThisBrowser(context);

    return { ok: true as const };
  }),
  activity: api.activity.handler(() => withOrg(requestOrgId(), memberActivity)),
};
