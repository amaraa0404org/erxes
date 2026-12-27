import { caller, organizations, requestOrgId, roles, users, withOrg } from '@erxes/core-db';
import { and, eq, sql } from 'drizzle-orm';
import { httpOf, unscoped } from '~/orpc';
import { workspacesOf } from '../personal/membership';

/** A member session's one workspace. */
const ownWorkspace = async () => {
  const rows = await withOrg(requestOrgId(), (tx) =>
    tx
      .select({
        orgId: organizations.id,
        name: organizations.name,
        logoUrl: organizations.logoUrl,
        role: roles.name,
        owner: sql<boolean>`${users.role} = 'owner'`,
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
      homeOrgId: rows.find((row) => !row.signIn)?.orgId ?? '',
      organizations: rows,
    };
  }),
};
