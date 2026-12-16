import { config } from '~/config';
import { accessible } from '../personal/session';
import { httpOf, unscoped } from '~/orpc';
import { runBilling } from './billing.service';
import { atHome, homeSessionOf } from './homeSession';
import { linkWorkspace, unlinkWorkspace } from './link.service';
import { workspacesOf, type HomeSession } from './links';

const listOf = async (home: HomeSession) => ({
  enabled: config.auth.multiOrg,
  billingEnabled: Boolean(config.billing.url && config.billing.secret),
  homeOrgId: home.orgId,
  organizations: await workspacesOf(home),
});

export const workspacesRouter = {
  list: unscoped.workspaces.list.handler(async ({ context }) => {
    const person = httpOf(context).req.personal;

    if (!person) return listOf(homeSessionOf(context));
    const organizations = await accessible(person);

    return {
      enabled: true,
      billingEnabled: Boolean(config.billing.url && config.billing.secret),
      homeOrgId: organizations[0]?.orgId ?? '',
      organizations,
    };
  }),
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
