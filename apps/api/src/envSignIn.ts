import { z } from 'zod';
import { flag, list, optional, overrideUrl, signInApps, text } from './envFields';

/** The part of `env.ts` about where people sign in, and with what. */
export const signInEnv = {
  // People sign in at a server of its own (docs/personal-accounts.md): its address, on core.
  SIGN_IN_URL: overrideUrl,
  // On that server: the erxes it signs in to, and the other sites it signs in to.
  SIGN_IN_FOR: overrideUrl,
  SIGN_IN_APPS: signInApps,
  // Other ways to sign in: Google, any OpenID Connect provider, and code of your own.
  SIGN_IN_PASSWORD: flag,
  GOOGLE_SIGN_IN_CLIENT_ID: text,
  GOOGLE_SIGN_IN_CLIENT_SECRET: text,
  OIDC_ISSUER: optional(z.url({ protocol: /^https$/, error: 'an https:// address' })),
  OIDC_CLIENT_ID: text,
  OIDC_CLIENT_SECRET: text,
  OIDC_LABEL: text,
  OIDC_TRUST_EMAIL: flag,
  OIDC_DOMAINS: list,
};

const SignInEnv = z.object({ ...signInEnv, CORE_MULTI_ORG: flag });

/** What can't be set together, or alone. */
export const signInProblems = (env: z.infer<typeof SignInEnv>) => [
  (env.SIGN_IN_URL ?? env.SIGN_IN_FOR) &&
    !env.CORE_MULTI_ORG &&
    'SIGN_IN_URL and SIGN_IN_FOR sign in people, not members: set CORE_MULTI_ORG too',
  env.SIGN_IN_URL &&
    env.SIGN_IN_FOR &&
    'SIGN_IN_URL is for erxes, SIGN_IN_FOR for its sign-in server: set one of them',
  !env.GOOGLE_SIGN_IN_CLIENT_ID !== !env.GOOGLE_SIGN_IN_CLIENT_SECRET &&
    'Set GOOGLE_SIGN_IN_CLIENT_ID and GOOGLE_SIGN_IN_CLIENT_SECRET together',
  new Set([!env.OIDC_ISSUER, !env.OIDC_CLIENT_ID, !env.OIDC_CLIENT_SECRET]).size > 1 &&
    'Set OIDC_ISSUER, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET together',
];
