import { SIGN_IN_START } from '@erxes/core-contract/workspacePaths';
import { caller, requestOrgId, withSystem } from '@erxes/core-db';
import { completeTwoFactor } from '~/modules/auth/twoFactor.service';
import { acceptInvitation, invitationInfo } from '~/modules/auth/tokens.service';
import { findWorkspace } from '~/modules/auth/workspace.service';
import { requestPasswordReset, resetPassword } from '~/modules/auth/passwordReset.service';
import { updateAppearance } from '~/modules/auth/account.service';
import { getSession, markOnboarded, signIn, recordSignedIn } from '~/modules/auth/auth.service';
import { listMyOrganizations, switchOrganization } from '~/modules/auth/organizationSwitch.service';
import { listSignInProviders, signInWithProvider } from '~/modules/auth/providerSignIn.service';
import { runSetup, setupRequired } from '~/modules/setup/setup.service';
import { type CoreContext, httpOf, scoped, unscoped } from '~/orpc';
import { sessionClaims } from '~/http/auth';
import { oldNameOf } from '~/http/oldAddress';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { finishWithFactor } from '../personal/secondFactor';
import { registrationOpen } from '../personal/session';
import { elsewhere, signInWithPassword } from '../personal/signIn';
import { readHint } from '../signInServer/hints';
import { memberSecurityRoutes } from './memberSecurity.router';
import { finishSignIn, startMemberSession } from './memberSession';
import { openOwnersAccount, signInOptions, signInWithMethod } from './signInOptions';
import { signOut } from './signOut';

/** A call at a workspace's old address is about that one, unless it names another. */
const atAddress = <T extends { organizationId?: string; subdomain?: string }>(
  context: CoreContext,
  input: T,
): T =>
  input.organizationId || input.subdomain
    ? input
    : { ...input, subdomain: oldNameOf(httpOf(context).req) };

export const authRouter = {
  ...memberSecurityRoutes,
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

    const asked = atAddress(context, input);

    // A server many organisations share signs people in as themselves. Naming one organisation
    // (its employee app, its own sign-in) still signs in as its member, there only.
    if (config.auth.multiOrg && !asked.organizationId && !asked.subdomain) {
      return signInWithPassword(context, asked);
    }

    return finishSignIn(context, await signIn(asked, httpOf(context).req.get('host')));
  }),
  signInAt: unscoped.auth.signInAt.handler(async ({ input }) => ({
    redirect: (await elsewhere(input.email))?.redirect ?? null,
  })),
  signInWithMethod: unscoped.auth.signInWithMethod.handler(({ input, context }) =>
    signInWithMethod(context, input),
  ),
  signInProviders: unscoped.auth.signInProviders.handler(({ input, context }) =>
    listSignInProviders(atAddress(context, input), httpOf(context).req.get('host')),
  ),
  signInRequest: unscoped.auth.signInRequest.handler(({ input }) => readHint(input.hint)),
  workspace: unscoped.auth.workspace.handler(({ input, context }) =>
    findWorkspace(atAddress(context, input), httpOf(context).req.get('host')),
  ),
  organizations: unscoped.auth.organizations.handler(() => listMyOrganizations()),
  switchOrganization: unscoped.auth.switchOrganization.handler(async ({ input, context }) => {
    const { req } = httpOf(context);

    // The link signs a browser in: an app or a key acting as the member never gets one, not
    // even beside someone's session cookie.
    if (req.headers.authorization || !(await sessionClaims(req)))
      throw fail('NOT_ALLOWED', 'Switch organisations in erxes, signed in');

    return switchOrganization(input.organizationId);
  }),
  signInWithProvider: unscoped.auth.signInWithProvider.handler(async ({ input, context }) =>
    finishSignIn(
      context,
      await signInWithProvider(atAddress(context, input), httpOf(context).req.get('host')),
    ),
  ),
  signInTwoFactor: unscoped.auth.signInTwoFactor.handler(async ({ input, context }) => {
    const person = await finishWithFactor(context, input);

    if (person) return person;

    const { orgId, userId, from } = await completeTwoFactor(input);
    const session = await getSession(orgId, userId);

    await recordSignedIn(session.user, {
      twoFactor: input.code ? 'app' : 'recovery code',
      ...(from ? { method: 'switch', from } : {}),
    });
    await startMemberSession(context, userId, orgId);

    return session;
  }),
  signOut: unscoped.auth.signOut.handler(({ context }) => signOut(context)),
  me: scoped.auth.me.handler(() => getSession(requestOrgId(), caller('user').userId)),
  onboarded: scoped.auth.onboarded.handler(() => markOnboarded()),
  updateAppearance: scoped.auth.updateAppearance.handler(({ input }) => updateAppearance(input)),
  requestPasswordReset: unscoped.auth.requestPasswordReset.handler(({ input, context }) =>
    requestPasswordReset(atAddress(context, input)),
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
};
