import { orgOfPath, SIGN_IN_PATH } from '@erxes/core-contract/workspacePaths';
import { SignInRequest } from '@erxes/core-contract';
import { config } from '~/config';
import { listSignInProviders } from '../auth/providerSignIn.service';
import { invitationInfo } from '../auth/tokens.service';
import { keep, look } from './onceRows';
import { withQuery } from './pages';

/**
 * What erxes knows of a sign-in and its server doesn't: the invitation it is for, and the ways in
 * the workspace's plugins add. The sign-in page reads it by a name only this browser is given.
 */
const KIND = 'sign-in-hint';
const HINT_SECONDS = 3600;

/** The invitation link \`next\` is, as its token. */
export const invitationIn = (next: string) => {
  const url = new URL(next, config.app.url);

  return url.pathname.endsWith('/accept-invitation') ? url.searchParams.get('token') : null;
};

const providersFor = async (next: string) => {
  const orgId = orgOfPath(next);

  if (!orgId) return [];

  const { providers } = await listSignInProviders({ organizationId: orgId }, undefined);

  return providers.map((provider) => ({
    ...provider,
    url: withQuery(`${config.app.url}${SIGN_IN_PATH}`, { provider: provider.plugin, next }),
  }));
};

/** Leaves word for the sign-in page about the way to `next`; undefined when there is nothing to say. */
export const leaveHint = async (next: string) => {
  const token = invitationIn(next);

  const [invitation, providers] = await Promise.all([
    // An invitation that is over says so on its own page.
    token ? invitationInfo(token).catch(() => null) : null,
    providersFor(next).catch(() => []),
  ]);

  if (!invitation && !providers.length) return undefined;

  return keep(KIND, SignInRequest.parse({ invitation, providers }), HINT_SECONDS);
};

export const readHint = async (hint: string) =>
  (await look(KIND, hint, SignInRequest)) ?? { invitation: null, providers: [] };
