import { caller, requestOrgId } from '@erxes/core-db';
import { fail } from '~/http/errors';
import { httpOf, type CoreContext } from '~/orpc';

/**
 * The browser session's own member, from any of its organisations: the person signed in to
 * this browser. Only a session cookie carries one, so an API key, an app, an agent acting for
 * the member, the assistant, erxes support and plugins are refused.
 */
export const homeSessionOf = (context: CoreContext) => {
  const home = httpOf(context).req.homeSession;
  const who = caller();

  if (
    !home ||
    who.type !== 'user' ||
    who.apiKeyId ||
    who.via ||
    who.support ||
    who.key ||
    who.onBehalfOf ||
    who.assistant
  ) {
    throw fail('HOME_SESSION_REQUIRED', 'Sign in to erxes in this browser to do this');
  }

  return home;
};

/** Linking, unlinking and sharing happen in the session's own organisation, never a linked one. */
export const atHome = (context: CoreContext) => {
  const home = homeSessionOf(context);

  if (home.orgId !== requestOrgId()) {
    throw fail('HOME_SESSION_REQUIRED', 'Do this from the organisation you signed in to');
  }

  return home;
};
