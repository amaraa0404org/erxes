import {
  entitlements,
  newId,
  organizations,
  runAs,
  system,
  type Transaction,
  users,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import type { WorkspaceRow, Workspaces, WorkspaceSearch, WorkspaceStatus } from '@erxes/extension';
import { and, asc, eq, ilike, isNotNull, isNull, ne, or, type SQL, sql } from 'drizzle-orm';
import { fail, fromDatabase } from '~/http/errors';
import { recordAudit } from '~/modules/audit/audit.service';
import { forgetEntitlements, refreshEntitlements } from '~/modules/plans/entitlements';
import { tellOwnersOfStanding } from './closingNotices';
import { restoreWorkspace, startWorkspaceDeletion } from './deletion';
import { insertOrganization } from './organizations.service';
import { giveTimeBack } from './timeBack';
import { tellPluginManagers } from './workspaceNotices';

const PAGE = 50;
const PAGE_MAX = 200;

/** Who signs in. Members kept on the team without sign-in take no seat, nor does erxes support. */
const seated = and(
  ne(users.status, 'disabled'),
  eq(users.isSupport, false),
  eq(users.canSignIn, true),
);

export const seatCount = async (tx: Transaction) => {
  const [row] = await tx
    .select({ members: sql<number>`count(*)::int` })
    .from(users)
    .where(seated);

  return row?.members ?? 0;
};

const noSuchWorkspace = () => fail('NOT_FOUND', 'No such workspace');

/** An address another workspace has is TAKEN, as members' own requests answer it. */
const taken = (error: unknown) => {
  throw fromDatabase(error);
};

const ownerEmail = sql<string | null>`(
  select ${users.email} from ${users}
  where ${users.orgId} = ${organizations.id} and ${users.role} = 'owner' and ${users.isSupport} = false
  order by ${users.createdAt} limit 1
)`;

const deletedBy = sql<string | null>`(
  select ${users.email} from ${users}
  where ${users.orgId} = ${organizations.id} and ${users.id} = ${organizations.deletedBy}
)`;

const seats = sql<number>`(
  select count(*)::int from ${users} where ${users.orgId} = ${organizations.id} and ${seated}
)`;

const byName = sql`lower(${organizations.name})`;

const standing = sql<WorkspaceStatus>`coalesce(${entitlements.orgStatus}, 'active')`;

const rowsWhere = async (where: SQL | undefined, limit: number): Promise<WorkspaceRow[]> => {
  const rows = await withSystem('every workspace', (tx) =>
    tx
      .select({
        orgId: organizations.id,
        name: organizations.name,
        subdomain: organizations.subdomain,
        status: standing,
        closedReason: entitlements.closedReason,
        ownerEmail,
        seats,
        timezone: organizations.timezone,
        createdAt: organizations.createdAt,
        deletedAt: organizations.deletedAt,
        purgeAt: organizations.purgeAt,
        deletedBy,
      })
      .from(organizations)
      .leftJoin(entitlements, eq(entitlements.orgId, organizations.id))
      .where(where)
      .orderBy(byName, asc(organizations.id))
      .limit(limit),
  );

  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    deletedAt: row.deletedAt?.toISOString() ?? null,
    purgeAt: row.purgeAt?.toISOString() ?? null,
  }));
};

const matching = (search: string) => {
  const like = `%${search.replace(/[\\%_]/g, String.raw`\$&`)}%`;

  return or(
    ilike(organizations.name, like),
    ilike(organizations.subdomain, like),
    eq(organizations.id, search),
    sql`exists (select 1 from ${users} where ${users.orgId} = ${organizations.id} and ${users.role} = 'owner' and ${users.email} ilike ${like})`,
  );
};

const SHOWN = {
  active: and(isNull(organizations.deletedAt), sql`${standing} = 'active'`),
  closed: and(isNull(organizations.deletedAt), sql`${standing} <> 'active'`),
  deleted: isNotNull(organizations.deletedAt),
};

/** Those after the workspace the page before ended with. */
const following = (orgId: string) =>
  sql`(${byName}, ${organizations.id}) > (select lower(o.name), o.id from ${organizations} o where o.id = ${orgId})`;

const list = async ({ search, show, after, limit }: WorkspaceSearch = {}) => {
  const size = Math.min(limit ?? PAGE, PAGE_MAX);
  const term = search?.trim();

  const found = await rowsWhere(
    and(
      term ? matching(term) : undefined,
      show && SHOWN[show],
      after ? following(after) : undefined,
    ),
    size + 1,
  );

  const rows = found.slice(0, size);

  return { rows, next: found.length > size ? (rows.at(-1)?.orgId ?? null) : null };
};

const get = async (orgId: string) => (await rowsWhere(eq(organizations.id, orgId), 1))[0] ?? null;

const create: Workspaces['create'] = async ({ name, subdomain, country, owner }) => {
  const { organization } = await withSystem('new workspace', async (tx) => {
    const made = await insertOrganization(tx, {
      name,
      country,
      subdomain: subdomain ?? `org-${newId().toLowerCase()}`,
      owner,
    });

    await withOrg(made.organization.id, (scoped) =>
      runAs(system('server console'), () =>
        recordAudit(scoped, {
          action: 'organization.created',
          targetType: 'organization',
          targetId: made.organization.id,
          targetLabel: name,
        }),
      ),
    );

    return made;
  }).catch(taken);

  return { orgId: organization.id };
};

const requireReason = (reason: string) => {
  if (reason.trim()) return;

  const message = 'Say why it is closed: its owners read it';

  throw fail('INVALID_INPUT', message, { issues: [{ path: ['reason'], message }] });
};

/** Opens or closes a workspace. One waiting to be removed opens only by restoring it. */
const setStatus: Workspaces['setStatus'] = async (orgId, ...[status, why]) => {
  if (why) requireReason(why.reason);

  const reason = why?.reason ?? null;

  const change = () =>
    withOrg(orgId, async (tx) => {
      const [org] = await tx
        .select()
        .from(organizations)
        .where(eq(organizations.id, orgId))
        .for('no key update')
        .limit(1);

      if (!org) throw noSuchWorkspace();

      if (org.deletedAt) {
        throw fail('WORKSPACE_DELETED', 'The workspace was deleted: restore it first');
      }

      const [before] = await tx
        .select({ status: entitlements.orgStatus, reason: entitlements.closedReason })
        .from(entitlements)
        .innerJoin(organizations, eq(organizations.id, entitlements.orgId))
        .where(eq(organizations.id, orgId))
        .limit(1);

      const was = { status: before?.status ?? 'active', reason: before?.reason ?? null };

      if (was.status === status && was.reason === reason) return false;

      if (status === 'active') await giveTimeBack(tx, orgId);

      const now = { orgStatus: status, closedReason: reason };

      await tx
        .insert(entitlements)
        .values({ orgId, ...now })
        .onConflictDoUpdate({ target: entitlements.orgId, set: now });

      await recordAudit(tx, {
        action: 'organization.status_changed',
        targetType: 'organization',
        targetId: orgId,
        targetLabel: org.name,
        changes: { status: [was.status, status], reason: [was.reason, reason] },
      });

      return true;
    });

  await runAs(system('server console'), () =>
    withSystem('open or close a workspace', async (tx) => {
      if (await change()) await tellOwnersOfStanding(tx, orgId);
    }),
  );
  forgetEntitlements(orgId);
};

/** Every workspace on this server, as an extension manages them (`ExtensionTools.workspaces`). */
export const allWorkspaces: Workspaces = {
  list,
  get,
  create,
  setStatus,
  remove: async (orgId, { now } = { now: false }) => {
    if (!(await startWorkspaceDeletion(orgId, { now }))) throw noSuchWorkspace();
  },
  restore: (orgId) => restoreWorkspace(orgId).catch(taken),
  refreshPlan: async (orgId) => {
    if (!(await get(orgId))) throw noSuchWorkspace();

    forgetEntitlements(orgId);
    await refreshEntitlements(orgId);
  },
  tell: tellPluginManagers,
};
