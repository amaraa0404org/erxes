import { config } from '~/config';
import { endAccountSession, type Person, personOfCookie } from '~/http/accountSession';
import { fail } from '~/http/errors';
import { httpOf, unscoped } from '~/orpc';
import { signInOptions, signInWithMethod } from '../auth/signInOptions';
import { askPasskey, signInWithPasskey } from '../personal/passkeys';
import { profileOf } from '../personal/profile';
import { finishWithFactor } from '../personal/secondFactor';
import { securityRoutes } from '../personal/security';
import { personOf, registrationOpen } from '../personal/session';
import { elsewhere, signInWithPassword, startWithCode, verifyCode } from '../personal/signIn';
import { readHint } from './hints';
import { pictureOf } from './picture.http';

/** Who is signed in, as `personal.get` says it, with nothing of any workspace: erxes knows those. */
const identity = async (person: Person) => {
  const { twoFactorEnabled, ...profile } = await profileOf(person);

  return {
    ...profile,
    avatarUrl: pictureOf(profile.id, profile.avatarUrl),
    twoFactor: twoFactorEnabled,
    canCreate: false,
    ownedWorkspaces: 0,
    workspaceLimit: 0,
    billingEnabled: false,
    erxesAi: false,
    serverPages: [],
    contactHost: null,
    organizations: [],
    deleted: [],
    locked: [],
  };
};

const { auth, personal } = unscoped;

/** The part of core's API a sign-in server answers: what its pages call, and no workspace's. */
export const signInRouter = {
  auth: {
    setupStatus: auth.setupStatus.handler(() => ({
      required: false,
      multiOrg: true,
      registration: registrationOpen(),
      signInPage: null,
      signIn: signInOptions(),
    })),
    signIn: auth.signIn.handler(async ({ input, context }) => {
      const redirect = await elsewhere(input.email);

      if (redirect) return redirect;

      if (!config.auth.signIn.password) {
        throw fail('SIGN_IN_UNAVAILABLE', "This server doesn't sign in with a password");
      }

      return signInWithPassword(context, input);
    }),
    signInAt: auth.signInAt.handler(async ({ input }) => ({
      redirect: (await elsewhere(input.email))?.redirect ?? null,
    })),
    signInWithMethod: auth.signInWithMethod.handler(({ input, context }) =>
      signInWithMethod(context, input),
    ),
    signInProviders: auth.signInProviders.handler(() => ({
      organization: null,
      password: false,
      providers: [],
    })),
    signInRequest: auth.signInRequest.handler(({ input }) => readHint(input.hint)),
    signInTwoFactor: auth.signInTwoFactor.handler(async ({ input, context }) => {
      const person = await finishWithFactor(context, input);

      if (!person) throw fail('CHALLENGE_EXPIRED', 'Sign in again: the time to enter a code is up');

      return person;
    }),
    signOut: auth.signOut.handler(async ({ context }) => {
      const { req, res } = httpOf(context);

      if (await personOfCookie(req)) await endAccountSession(req, res);

      return { ok: true as const, workspaces: [] };
    }),
  },
  personal: {
    start: personal.start.handler(({ input }) => startWithCode(input.email)),
    verify: personal.verify.handler(({ context, input }) => verifyCode(context, input)),
    passkeyStart: personal.passkeyStart.handler(() => askPasskey()),
    signInWithPasskey: personal.signInWithPasskey.handler(({ context, input }) =>
      signInWithPasskey(context, input),
    ),
    ...securityRoutes,
    get: personal.get.handler(({ context }) => identity(personOf(context))),
  },
};
