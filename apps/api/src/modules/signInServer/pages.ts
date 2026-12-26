import { SIGN_IN_START } from '@erxes/core-contract/workspacePaths';

/** Where the sign-in server sends people back to erxes. */
export const ERXES_CALLBACK = `${SIGN_IN_START}/callback`;

/** Where the sign-in server asks erxes who is signed in there already. */
export const BRIDGE = '/core/v1/sign-in/bridge';

/** The full address `page` with `added` in its query; undefined values are left out. */
export const withQuery = (page: string, added: Record<string, string | undefined>) => {
  const url = new URL(page);

  Object.entries(added).forEach(([name, value]) => {
    if (value !== undefined) url.searchParams.set(name, value);
  });

  return url.href;
};
