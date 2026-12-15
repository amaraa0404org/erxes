import { caller, requestOrgId } from '@erxes/core-db';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { httpOf, unscoped, type CoreContext } from '~/orpc';
import { runBilling } from './billing.service';
import { linkWorkspace, unlinkWorkspace } from './link.service';
import { workspacesOf, type HomeSession } from './links';

/** The browser session's own member, from any of its organisations. */
const homeSessionOf = (context: CoreContext) => {
  const home = httpOf(context).req.homeSession;
  const who = caller();

  if (!home || who.type !== 'user' || who.apiKeyId || who.via || who.support) {
    throw fail('HOME_SESSION_REQUIRED', 'Sign in to erxes in this browser to do this');
  }

  return home;
};

/** Linking and unlinking happen in the session's own organisation, never a linked one. */
const atHome = (context: CoreContext) => {
  const home = homeSessionOf(context);

  if (home.orgId !== requestOrgId()) {
    throw fail('HOME_SESSION_REQUIRED', 'Link organisations from the one you signed in to');
  }

  return home;
};

const listOf = async (home: HomeSession) => ({
  enabled: config.auth.multiOrg,
  billingEnabled: Boolean(config.billing.url && config.billing.secret),
  homeOrgId: home.orgId,
  organizations: await workspacesOf(home),
});

export const workspacesRouter = {
  list: unscoped.workspaces.list.handler(({ context }) => listOf(homeSessionOf(context))),
  link: unscoped.workspaces.link.handler(async ({ input, context }) => {
    const home = atHome(context);

    await linkWorkspace(home, input);

    return listOf(home);
  }),
  unlink: unscoped.workspaces.unlink.handler(async ({ input, context }) => {
    const home = atHome(context);

    await unlinkWorkspace(home, input.organizationId);

    return listOf(home);
  }),
  billing: unscoped.workspaces.billing.handler(({ input }) => runBilling(input)),
};
