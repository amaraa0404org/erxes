import { caller, organizations, requestOrgId, roles, users, withOrg } from '@erxes/core-db';
import { and, eq } from 'drizzle-orm';
import { config } from '~/config';
import { httpOf, unscoped } from '~/orpc';
import { workspacesOf } from '../personal/membership';
import { runBilling } from './billing.service';

/** A member session's one workspace. */
const ownWorkspace = async () => {
  const rows = await withOrg(requestOrgId(), (tx) =>
    tx
      .select({
        orgId: organizations.id,
        name: organizations.name,
        role: roles.name,
        userId: users.id,
      })
      .from(users)
      .innerJoin(organizations, eq(organizations.id, users.orgId))
      .innerJoin(roles, and(eq(roles.orgId, users.orgId), eq(roles.key, users.role)))
      .where(eq(users.id, caller('user').userId))
      .limit(1),
  );

  return rows.map((row) => ({ ...row, signIn: null }));
};

export const workspacesRouter = {
  list: unscoped.workspaces.list.handler(async ({ context }) => {
    const person = httpOf(context).req.personal;
    const rows = person ? await workspacesOf(person) : await ownWorkspace();

    return {
      personal: Boolean(person),
      billingEnabled: Boolean(config.billing.url && config.billing.secret),
      homeOrgId: rows.find((row) => !row.signIn)?.orgId ?? '',
      organizations: rows,
    };
  }),
  billing: unscoped.workspaces.billing.handler(({ input }) => runBilling(input)),
};
