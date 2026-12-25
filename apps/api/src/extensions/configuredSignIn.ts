import { oidcSignIn, type SignInMethod } from '@erxes/extension';
import { config } from '~/config';

const GOOGLE_ICON =
  'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 48 48%22%3E%3Cpath fill=%22%23EA4335%22 d=%22M24 9.5c3.5 0 6.7 1.2 9.2 3.6l6.9-6.9C35.9 2.4 30.5 0 24 0 14.6 0 6.5 5.4 2.6 13.2l8 6.2C12.4 13.7 17.7 9.5 24 9.5z%22/%3E%3Cpath fill=%22%234285F4%22 d=%22M47 24.6c0-1.6-.2-3.1-.4-4.6H24v9h12.9c-.6 3-2.2 5.5-4.8 7.2l7.7 6C44.4 38 47 32 47 24.6z%22/%3E%3Cpath fill=%22%23FBBC05%22 d=%22M10.5 28.6A14.5 14.5 0 0 1 9.8 24c0-1.6.3-3.1.8-4.6l-8-6.2A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.2z%22/%3E%3Cpath fill=%22%2334A853%22 d=%22M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.2 1.5-4.9 2.3-8.2 2.3-6.3 0-11.6-4.2-13.5-9.9l-7.9 6.2C6.5 42.6 14.6 48 24 48z%22/%3E%3C/svg%3E';

let made: SignInMethod[] | null = null;

/** The ways to sign in that settings alone turn on: Google, and one OpenID Connect provider. */
export const configuredSignIn = () => {
  if (made) return made;

  const { google, oidc } = config.auth.signIn;

  made = [
    ...(google
      ? [
          oidcSignIn({
            id: 'google',
            label: 'Google',
            icon: GOOGLE_ICON,
            issuer: 'https://accounts.google.com',
            parameters: { prompt: 'select_account' },
            ...google,
          }),
        ]
      : []),
    ...(oidc ? [oidcSignIn({ id: 'oidc', ...oidc })] : []),
  ];

  return made;
};
