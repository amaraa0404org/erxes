import type { Extension, SignInMethod } from '@erxes/extension';
import { inTurn } from '~/lib/inTurn';
import { configuredSignIn } from './configuredSignIn';

const NAME = /^[a-z][a-z0-9-]{0,39}$/;

let loaded: Extension[] = [];

/** Every way to sign in besides email, in the order the sign-in page shows them. */
export const signInMethods = (): SignInMethod[] => [
  ...configuredSignIn(),
  ...loaded.flatMap((extension) => extension.signIn ?? []),
];

export const signInMethod = (id: string) => signInMethods().find((method) => method.id === id);

export const extensions = (): readonly Extension[] => loaded;

/** What decides each workspace's plugins; null when every workspace has them all. */
export const planSource = () => loaded.find((extension) => extension.plans)?.plans ?? null;

const assertNames = (what: string, names: string[]) => {
  const wrong = names.find((name, index) => !NAME.test(name) || names.indexOf(name) !== index);

  if (wrong !== undefined) {
    throw new Error(
      `${what} "${wrong}": use lowercase letters, digits and dashes, and each name once`,
    );
  }
};

const check = (list: Extension[]) => {
  assertNames(
    'extension',
    list.map((extension) => extension.name),
  );
  assertNames(
    'sign-in method',
    signInMethods().map((method) => method.id),
  );

  for (const { name, web, jobs } of list) {
    assertNames(
      `${name}'s page`,
      (web?.pages ?? []).map((page) => page.path),
    );
    assertNames(
      `${name}'s job`,
      (jobs ?? []).map((job) => job.name),
    );
  }

  const planners = list.filter((extension) => extension.plans).map((extension) => extension.name);

  if (planners.length > 1) {
    throw new Error(`${planners.join(' and ')} both decide plans: a server has one plan source`);
  }
};

/** What this server runs with besides core, once at startup before it takes requests. */
export const useExtensions = (list: Extension[]) => {
  const before = loaded;

  loaded = list;

  try {
    check(list);
  } catch (error) {
    loaded = before;

    throw error;
  }
};

/** The method an email must use: its company manages sign-in there. */
export const methodClaiming = (email: string) =>
  inTurn(signInMethods(), async (method) => ((await method.claims?.(email)) ? method : null));
