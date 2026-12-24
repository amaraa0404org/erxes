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
import { SESSION_COOKIE, sessionCookieOptions } from '~/http/cookies';
import { startSession as startBrowserSession } from '~/http/session';
import {
  changeOwnPassword,
  mySignIns,
  sessionVersionOf,
  signOutEverywhere,
  updateAppearance,
} from '~/modules/auth/account.service';
import { getSession, markOnboarded, signIn, recordSignedIn } from '~/modules/auth/auth.service';
import { listSignInProviders, signInWithProvider } from '~/modules/auth/providerSignIn.service';
import { runSetup, setupRequired } from '~/modules/setup/setup.service';
import { httpOf, scoped, unscoped, type CoreContext } from '~/orpc';
import { isLinkedRequest } from '~/http/linkedOrg';
import { keepLink } from '~/modules/workspaces/link.service';
import { config } from '~/config';
import { recordPersonalEvent } from '../personal/activity';
import { challengeFor, verifyAccountFactor } from '../personal/security';
import { personalLogin } from '../personal/login';
import { issueAccount, registrationOpen } from '../personal/session';
import { keepAccount } from '~/modules/profile/accountMembers';

/** Signs the member in on this browser (HttpOnly session cookie). */
const startSession = async (context: CoreContext, userId: string, orgId: string) => {
  const sessionVersion = await withOrg(orgId, () => sessionVersionOf(userId));

  const { req, res } = httpOf(context);

  await startBrowserSession(req, res, { userId, orgId, sessionVersion });
};

type SignInAnswer =
  | Awaited<ReturnType<typeof signIn>>
  | Awaited<ReturnType<typeof signInWithProvider>>;

const started = (result: SignInAnswer): result is Extract<SignInAnswer, { user: unknown }> =>
  'user' in result;

/**
 * A checked sign-in starts the session. Two-factor members get none until the second step, nor
 * does a password that opens several organisations until the member picks one.
 */
const finishSignIn = async <T extends SignInAnswer>(context: CoreContext, result: T) => {
  if (started(result)) await startSession(context, result.user.id, result.organization.id);

  return result;
};

/**
 * A change the member made from one of their own sessions (not a key or an app) keeps their
 * personal account: its bindings follow to the new session version. A reset, disable or enable
 * by someone else ends them.
 */
const keepOwnAccount = async (context: CoreContext) => {
  const { sessionVersion } = httpOf(context).req;

  if (sessionVersion !== undefined) await keepAccount(caller('user').userId, sessionVersion);
};

/**
 * After a change that ends the member's other sessions, this browser stays signed in: its cookie
 * is renewed and the member's link follows. In a linked organisation the cookie is the home
 * member's, so it stays as it is. Bearer callers get a fresh token at their next sign-in.
 */
const keepThisBrowser = async (context: CoreContext) => {
  await keepOwnAccount(context);

  const { req } = httpOf(context);

  if (req.personal || req.headers.authorization || req.sessionVersion === undefined) return;

  const { userId } = caller('user');
  const orgId = requestOrgId();

  await keepLink(userId, req.sessionVersion);

  if (!isLinkedRequest(req, orgId)) await startSession(context, userId, orgId);
};

const endSession = (context: CoreContext) => {
  const { req, res } = httpOf(context);

  res.clearCookie(SESSION_COOKIE, { ...sessionCookieOptions(req), maxAge: undefined });
};

export const authRouter = {
  setupStatus: unscoped.auth.setupStatus.handler(async () => ({
    ...(config.auth.multiOrg ? { multiOrg: true, registration: registrationOpen() } : {}),
    required: await withSystem('setup status', (tx) => setupRequired(tx)),
  })),
  setup: unscoped.auth.setup.handler(async ({ input, context }) => {
    const { organization, owner } = await runSetup(input, httpOf(context).req.get('host'));

    await startSession(context, owner.id, organization.id);

    return getSession(organization.id, owner.id);
  }),
  signIn: unscoped.auth.signIn.handler(async ({ input, context }) => {
    const login = await personalLogin(input);

    if (login) {
      const challenge = await challengeFor(login);

      if (challenge) return challenge;
      await issueAccount(context, login.accountId, login.sessionVersion);
      await recordPersonalEvent(login.accountId, 'account.signed_in', { method: 'password' });

      return { personal: true as const };
    }

    return finishSignIn(context, await signIn(input, httpOf(context).req.get('host')));
  }),
  signInProviders: unscoped.auth.signInProviders.handler(({ input, context }) =>
    listSignInProviders(input, httpOf(context).req.get('host')),
  ),
  workspace: unscoped.auth.workspace.handler(({ input, context }) =>
    findWorkspace(input, httpOf(context).req.get('host')),
  ),
  signInWithProvider: unscoped.auth.signInWithProvider.handler(async ({ input, context }) =>
    finishSignIn(context, await signInWithProvider(input, httpOf(context).req.get('host'))),
  ),
  signInTwoFactor: unscoped.auth.signInTwoFactor.handler(async ({ input, context }) => {
    const account = await verifyAccountFactor(input);

    if (account) {
      await issueAccount(context, account.accountId, account.version);
      await recordPersonalEvent(account.accountId, 'account.signed_in', {
        method: input.code ? 'authenticator' : 'recovery code',
      });

      return { personal: true as const };
    }

    const { orgId, userId } = await completeTwoFactor(input);
    const session = await getSession(orgId, userId);

    await recordSignedIn(session.user, { twoFactor: input.code ? 'app' : 'recovery code' });
    await startSession(context, userId, orgId);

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
    const session = await sessionClaims(httpOf(context).req, { signOut: true });

    const member = session && (await memberOf(session.orgId, session.userId));

    if (session && member) {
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
    }

    endSession(context);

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

    await startSession(context, userId, orgId);

    return getSession(orgId, userId);
  }),
  invitation: unscoped.auth.invitation.handler(({ input }) => invitationInfo(input.token)),
  acceptInvitation: unscoped.auth.acceptInvitation.handler(async ({ input, context }) => {
    const { orgId, userId } = await acceptInvitation(input);

    await startSession(context, userId, orgId);

    return getSession(orgId, userId);
  }),
  signOutEverywhere: scoped.auth.signOutEverywhere.handler(async ({ context }) => {
    const result = await signOutEverywhere();

    // Signing out everywhere ends sessions and links, not the person's own profile.
    await keepOwnAccount(context);

    // In a linked organisation that member's sessions and link end; the home sign-in stays.
    if (!isLinkedRequest(httpOf(context).req, requestOrgId())) endSession(context);

    return result;
  }),
  signIns: scoped.auth.signIns.handler(() => mySignIns()),
};
