import { caller, organizations, requestOrgId, roles, users, withOrg } from '@erxes/core-db';
import { and, eq, sql } from 'drizzle-orm';
import type { Request } from 'express';
import { config } from '~/config';
import { personOfCookie } from '~/http/accountSession';
import { memberSessions } from '~/http/auth';
import { httpOf, unscoped } from '~/orpc';
import { workspacesOf } from '../personal/membership';

interface Member {
  orgId: string;
  userId: string;
}

/** The workspace of a member's own session. */
const workspaceOf = async ({ orgId, userId }: Member) => {
  const rows = await withOrg(orgId, (tx) =>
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
      .where(eq(users.id, userId))
      .limit(1),
  );

  return rows.map((row) => ({ ...row, signIn: null }));
};

/** The members a call may act as by sessions of their own: a token's one, or all the browser has. */
const ownMembers = (req: Request): Member[] | Promise<Member[]> =>
  req.headers.authorization
    ? [{ orgId: requestOrgId(), userId: caller('user').userId }]
    : memberSessions(req);

/** Everything the session opens: where a member signed in, and the person's other workspaces. */
const openedBy = async (req: Request) => {
  const own = (await Promise.all((await ownMembers(req)).map(workspaceOf))).flat();
  const person = req.personal ?? (req.headers.authorization ? null : await personOfCookie(req));
  const theirs = person ? await workspacesOf(person) : [];

  return [
    ...theirs.filter(({ orgId }) => own.every((row) => row.orgId !== orgId)),
    ...own,
  ].toSorted((one, other) => one.name.localeCompare(other.name));
};

export const workspacesRouter = {
  list: unscoped.workspaces.list.handler(async ({ context }) => {
    const { req } = httpOf(context);
    const rows = await openedBy(req);

    return {
      personal: Boolean(req.personal),
      scoped: config.auth.multiOrg,
      homeOrgId: req.personal ? (rows.find((row) => !row.signIn)?.orgId ?? '') : requestOrgId(),
      organizations: rows,
    };
  }),
};
