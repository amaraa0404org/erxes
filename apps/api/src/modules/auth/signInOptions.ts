import type { coreContract } from '@erxes/core-contract';
import { users, withOrg, withSystem } from '@erxes/core-db';
import type { InferContractRouterInputs } from '@orpc/contract';
import { eq } from 'drizzle-orm';
import { config } from '~/config';
import { signInMethod, signInMethods } from '~/extensions/extensions';
import { fail } from '~/http/errors';
import type { CoreContext } from '~/orpc';
import { createAccount, normalEmail } from '../personal/accounts';
import { canEmailCodes } from '../personal/codeEmail';
import { enterAs } from '../personal/enter';
import { attach } from '../personal/claimMembers';
import { enterWithIdentity } from '../personal/methods';
import { passkeyHost } from '../personal/passkeyRows';
import { httpOf } from '~/orpc';
import { signInMemberWithIdentity } from './memberIdentity';
import { finishSignIn } from './memberSession';
import { invalidCredentials } from './signInAccounts';
import { signInMethodsWork } from './signInMethods.http';

/** What the sign-in page offers on this server. */
export const signInOptions = () => ({
  password: config.auth.signIn.password,
  emailCode: config.auth.multiOrg && canEmailCodes(),
  methods: signInMethods()
    .filter((method) => method.button !== false)
    .filter((method) => method.kind === 'password' || signInMethodsWork())
    .map((method) => ({
      id: method.id,
      kind: method.kind,
      label: method.label,
      icon: method.icon ?? null,
      loginLabel: method.kind === 'password' ? (method.loginLabel ?? null) : null,
    })),
  passkeys: passkeyHost(),
  byEmail: signInMethodsWork() && signInMethods().some((method) => method.claims),
});

/** Signs in with a login and password this server's own code checks. */
export const signInWithMethod = async (
  context: CoreContext,
  input: InferContractRouterInputs<typeof coreContract>['auth']['signInWithMethod'],
) => {
  const method = signInMethod(input.method);

  if (method?.kind !== 'password') {
    throw fail('SIGN_IN_UNAVAILABLE', "This server doesn't sign in that way");
  }

  const identity = await method.check({ login: input.login, password: input.password });

  if (!identity) throw invalidCredentials();

  if (!config.auth.multiOrg) {
    const host = httpOf(context).req.get('host');

    return finishSignIn(context, await signInMemberWithIdentity(method, identity, host));
  }

  return enterWithIdentity(context, method, identity);
};

/**
 * First-run setup on a server many organisations share: whoever installs it owns the first one,
 * so their account is made with it, email and password as they typed them.
 */
export const openOwnersAccount = async (
  context: CoreContext,
  owner: { id: string; orgId: string; sessionVersion: number },
) => {
  const [member] = await withOrg(owner.orgId, (tx) =>
    tx
      .select({ email: users.email, fullName: users.fullName, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, owner.id))
      .limit(1),
  );

  if (!member?.email) throw new Error('setup: the new owner has no email');

  const accountId = await createAccount({ ...member, email: normalEmail(member.email) });

  await withSystem('setup: the owner’s account', (tx) => attach(tx, accountId, owner));
  await enterAs(context, accountId, { method: null, how: 'password' });
};
