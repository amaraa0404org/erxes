import { SIGN_IN_START } from '@erxes/core-contract/workspacePaths';
import { caller, db, requestOrgId, runAs, withOrg, withSystem } from '@erxes/core-db';
import {
  completeTwoFactor,
  disableTwoFactor,
  enableTwoFactor,
  regenerateRecoveryCodes,
  setupTwoFactor,
} from '~/modules/auth/twoFactor.service';
import { acceptInvitation, invitationInfo } from '~/modules/auth/tokens.service';
import { findWorkspace } from '~/modules/auth/workspace.service';
import { requestPasswordReset, resetPassword } from '~/modules/auth/passwordReset.service';
import { forgetAssistantSession } from '~/modules/notifications/assistantPush';
import { memberOf } from '~/http/members';
import { sessionClaims } from '~/http/auth';
import { recordAudit } from '~/modules/audit/audit.service';
import { sessionCookieOptions } from '~/http/cookies';
import { SESSION_COOKIE } from '~/http/readCookies';
import {
  changeOwnPassword,
  mySignIns,
  signOutEverywhere,
  updateAppearance,
} from '~/modules/auth/account.service';
import { getSession, markOnboarded, signIn, recordSignedIn } from '~/modules/auth/auth.service';
import { listSignInProviders, signInWithProvider } from '~/modules/auth/providerSignIn.service';
import { runSetup, setupRequired } from '~/modules/setup/setup.service';
import { httpOf, scoped, unscoped, type CoreContext } from '~/orpc';
import { config } from '~/config';
import { endAccountSession, personOfCookie } from '~/http/accountSession';
import { fail } from '~/http/errors';
import { membershipsOf } from '../personal/membership';
import { finishWithFactor } from '../personal/secondFactor';
import { registrationOpen } from '../personal/session';
import { elsewhere, signInWithPassword } from '../personal/signIn';
import { readHint } from '../signInServer/hints';
import { finishSignIn, startMemberSession } from './memberSession';
import { openOwnersAccount, signInOptions, signInWithMethod } from './signInOptions';

/**
 * After a change that ends the member's other sessions, this browser stays signed in: its cookie
 * is renewed. Bearer callers get a fresh token at their next sign-in.
 */
const keepThisBrowser = async (context: CoreContext) => {
  const { req } = httpOf(context);

  if (req.headers.authorization || req.sessionVersion === undefined) return;

  await startMemberSession(context, caller('user').userId, requestOrgId());
};

/** The member's phone stops getting this session's notifications, and the log says they left. */
const forgetSession = async (session: { orgId: string; userId: string; sessionId: string }) => {
  const member = await memberOf(session.orgId, session.userId);

  if (!member) return;

  await withOrg(session.orgId, (tx) =>
    runAs(member, async () => {
      await forgetAssistantSession(tx, session.sessionId);
      await recordAudit(tx, {
        action: 'auth.signed_out',
        targetType: 'user',
        targetId: session.userId,
      });
    }),
  );
};

const endSession = (context: CoreContext) => {
  const { req, res } = httpOf(context);

  res.clearCookie(SESSION_COOKIE, { ...sessionCookieOptions(req), maxAge: undefined });
};

export const authRouter = {
  setupStatus: unscoped.auth.setupStatus.handler(async () => ({
    required: await withSystem('setup status', (tx) => setupRequired(tx)),
    multiOrg: config.auth.multiOrg,
    registration: registrationOpen(),
    signInPage: config.signInServer.url ? SIGN_IN_START : null,
    signIn: signInOptions(),
  })),
  setup: unscoped.auth.setup.handler(async ({ input, context }) => {
    const { organization, owner } = await runSetup(input, httpOf(context).req.get('host'));

    if (config.auth.multiOrg) await openOwnersAccount(context, owner);
    else await startMemberSession(context, owner.id, organization.id);

    return getSession(organization.id, owner.id);
  }),
  signIn: unscoped.auth.signIn.handler(async ({ input, context }) => {
    const redirect = await elsewhere(input.email);

    if (redirect) return redirect;

    if (!config.auth.signIn.password) {
      throw fail('SIGN_IN_UNAVAILABLE', "This server doesn't sign in with a password");
    }

    // A server many organisations share signs people in as themselves. Naming one organisation
    // (its employee app) still signs in as its member, there only.
    if (config.auth.multiOrg && !input.organizationId && !input.subdomain) {
      return signInWithPassword(context, input);
    }

    return finishSignIn(context, await signIn(input, httpOf(context).req.get('host')));
  }),
  signInAt: unscoped.auth.signInAt.handler(async ({ input }) => ({
    redirect: (await elsewhere(input.email))?.redirect ?? null,
  })),
  signInWithMethod: unscoped.auth.signInWithMethod.handler(({ input, context }) =>
    signInWithMethod(context, input),
  ),
  signInProviders: unscoped.auth.signInProviders.handler(({ input, context }) =>
    listSignInProviders(input, httpOf(context).req.get('host')),
  ),
  signInRequest: unscoped.auth.signInRequest.handler(({ input }) => readHint(input.hint)),
  workspace: unscoped.auth.workspace.handler(({ input, context }) =>
    findWorkspace(input, httpOf(context).req.get('host')),
  ),
  signInWithProvider: unscoped.auth.signInWithProvider.handler(async ({ input, context }) =>
    finishSignIn(context, await signInWithProvider(input, httpOf(context).req.get('host'))),
  ),
  signInTwoFactor: unscoped.auth.signInTwoFactor.handler(async ({ input, context }) => {
    const person = await finishWithFactor(context, input);

    if (person) return person;

    const { orgId, userId } = await completeTwoFactor(input);
    const session = await getSession(orgId, userId);

    await recordSignedIn(session.user, { twoFactor: input.code ? 'app' : 'recovery code' });
    await startMemberSession(context, userId, orgId);

    return session;
  }),
  twoFactorSetup: scoped.auth.twoFactorSetup.handler(() => setupTwoFactor(db())),
  twoFactorEnable: scoped.auth.twoFactorEnable.handler(async ({ input, context }) => {
    const result = await enableTwoFactor(db(), input.code);

    // Other sessions ended; this browser stays signed in.
    await keepThisBrowser(context);

    return result;
  }),
  twoFactorDisable: scoped.auth.twoFactorDisable.handler(({ input }) =>
    disableTwoFactor(db(), input.password),
  ),
  twoFactorRecoveryCodes: scoped.auth.twoFactorRecoveryCodes.handler(({ input }) =>
    regenerateRecoveryCodes(db(), input.password),
  ),
  signOut: unscoped.auth.signOut.handler(async ({ context }) => {
    const { req, res } = httpOf(context);
    const person = await personOfCookie(req);

    const signedIn = person
      ? (await membershipsOf(person.accountId)).map((row) => ({
          ...row,
          sessionId: person.sessionId,
        }))
      : [await sessionClaims(req, { bearer: true })].flatMap((claims) => claims ?? []);

    await Promise.all(signedIn.map(forgetSession));

    if (person) await endAccountSession(req, res);
    else endSession(context);

    return { ok: true as const };
  }),
  me: scoped.auth.me.handler(() => getSession(requestOrgId(), caller('user').userId)),
  onboarded: scoped.auth.onboarded.handler(() => markOnboarded()),
  updateAppearance: scoped.auth.updateAppearance.handler(({ input }) => updateAppearance(input)),
  changePassword: scoped.auth.changePassword.handler(async ({ input, context }) => {
    const result = await changeOwnPassword(input);

    // Other sessions ended; this browser stays signed in.
    await keepThisBrowser(context);

    return result;
  }),
  requestPasswordReset: unscoped.auth.requestPasswordReset.handler(({ input }) =>
    requestPasswordReset(input),
  ),
  resetPassword: unscoped.auth.resetPassword.handler(async ({ input, context }) => {
    const { orgId, userId } = await resetPassword(input);

    await startMemberSession(context, userId, orgId);

    return getSession(orgId, userId);
  }),
  invitation: unscoped.auth.invitation.handler(({ input }) => invitationInfo(input.token)),
  acceptInvitation: unscoped.auth.acceptInvitation.handler(async ({ input, context }) => {
    const { orgId, userId } = await acceptInvitation(input);

    await startMemberSession(context, userId, orgId);

    return getSession(orgId, userId);
  }),
  signOutEverywhere: scoped.auth.signOutEverywhere.handler(async ({ context }) => {
    const result = await signOutEverywhere();

    endSession(context);

    return result;
  }),
  signIns: scoped.auth.signIns.handler(() => mySignIns()),
};
