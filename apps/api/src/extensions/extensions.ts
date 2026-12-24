import type { Extension, SignInMethod } from '@erxes/extension';
import { inTurn } from '~/lib/inTurn';
import { configuredSignIn } from './configuredSignIn';

const METHOD_ID = /^[a-z][a-z0-9-]{0,39}$/;

let loaded: Extension[] = [];

/** Every way to sign in besides email, in the order the sign-in page shows them. */
export const signInMethods = (): SignInMethod[] => [
  ...configuredSignIn(),
  ...loaded.flatMap((extension) => extension.signIn ?? []),
];

export const signInMethod = (id: string) => signInMethods().find((method) => method.id === id);

export const extensions = (): readonly Extension[] => loaded;

/** What this server runs with besides core, once at startup before it takes requests. */
export const useExtensions = (list: Extension[]) => {
  const before = loaded;

  loaded = list;

  const ids = signInMethods().map((method) => method.id);
  const wrong = ids.find((id, index) => !METHOD_ID.test(id) || ids.indexOf(id) !== index);

  if (wrong !== undefined) {
    loaded = before;

    throw new Error(
      `sign-in method "${wrong}": ids are lowercase letters, digits and dashes, each used once`,
    );
  }
};

/** The method an email must use: its company manages sign-in there. */
export const methodClaiming = (email: string) =>
  inTurn(signInMethods(), async (method) => ((await method.claims?.(email)) ? method : null));
