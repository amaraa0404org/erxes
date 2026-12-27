import {
  type Db,
  emailRamps,
  entitlements,
  files,
  organizations,
  type Transaction,
  users,
  withSystem,
} from '@erxes/core-db';
import type { WorkspaceRow, Workspaces, WorkspaceSearch, WorkspaceStatus } from '@erxes/extension';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import { config } from '~/config';
import { onServer } from '~/modules/files/fileSettings';
import { isPerson } from '~/modules/personal/membership';

const PAGE = 50;
const PAGE_MAX = 200;

/** How many workspaces whose emails stopped are named. */
const HALTED_MAX = 200;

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

const ownerEmail = sql<string | null>`(
  select ${users.email} from ${users}
  where ${users.orgId} = ${organizations.id} and ${users.role} = 'owner' and ${isPerson}
  order by ${users.createdAt} limit 1
)`;

const deletedBy = sql<string | null>`(
  select ${users.email} from ${users}
  where ${users.orgId} = ${organizations.id} and ${users.id} = ${organizations.deletedBy}
)`;

const people = sql<number>`(
  select count(*)::int from ${users} where ${users.orgId} = ${organizations.id} and ${isPerson}
)`;

const storage = sql<number>`(
  select coalesce(sum(${files.size}), 0) from ${files} where ${files.orgId} = ${organizations.id} and ${onServer}
)`.mapWith(Number);

const standing = sql<WorkspaceStatus>`coalesce(${entitlements.orgStatus}, 'active')`;

/**
 * What each order goes by. A page's `next` carries it for the last row, not that row's place, so a
 * workspace that moves between two pages takes no other's place. By `used` it can be missed itself:
 * one still to come that somebody opens meanwhile goes to the front, before the pages already read.
 */
const ORDERS = {
  name: { by: sql`lower(${organizations.name})`, type: sql`text`, first: asc, past: sql`>` },
  used: {
    by: sql`coalesce(${organizations.lastUsedAt}, '-infinity')`,
    type: sql`timestamptz`,
    first: desc,
    past: sql`<`,
  },
  new: { by: sql`${organizations.createdAt}`, type: sql`timestamptz`, first: desc, past: sql`<` },
} as const;

type Order = (typeof ORDERS)[keyof typeof ORDERS];

const rowsWhere = async (where: SQL | undefined, limit: number, { by, first }: Order) => {
  const rows = await withSystem('every workspace', (tx) =>
    tx
      .select({
        at: sql<string>`(${by})::text`,
        row: {
          orgId: organizations.id,
          name: organizations.name,
          subdomain: organizations.subdomain,
          status: standing,
          closedReason: entitlements.closedReason,
          deletedReason: organizations.deletedReason,
          ownerEmail,
          people,
          storage,
          timezone: organizations.timezone,
          createdAt: organizations.createdAt,
          lastUsedAt: organizations.lastUsedAt,
          deletedAt: organizations.deletedAt,
          purgeAt: organizations.purgeAt,
          deletedBy,
        },
      })
      .from(organizations)
      .leftJoin(entitlements, eq(entitlements.orgId, organizations.id))
      .where(where)
      .orderBy(first(by), first(organizations.id))
      .limit(limit),
  );

  return rows.map(({ at, row }): { at: string; row: WorkspaceRow } => ({
    at,
    row: {
      ...row,
      createdAt: row.createdAt.toISOString(),
      lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
      deletedAt: row.deletedAt?.toISOString() ?? null,
      purgeAt: row.purgeAt?.toISOString() ?? null,
    },
  }));
};

const matching = (search: string) => {
  const like = `%${search.replace(/[\\%_]/g, String.raw`\$&`)}%`;

  return or(
    ilike(organizations.name, like),
    ilike(organizations.subdomain, like),
    eq(organizations.id, search),
    sql`${organizations.id} in (select ${users.orgId} from ${users} where ${users.email} ilike ${like} and ${users.isSupport} = false)`,
  );
};

const SHOWN = {
  active: and(isNull(organizations.deletedAt), sql`${standing} = 'active'`),
  closed: and(isNull(organizations.deletedAt), sql`${standing} <> 'active'`),
  deleted: isNotNull(organizations.deletedAt),
};

/** Those after the row a page ended with: its id, a space, and what the order goes by. */
const following = (after: string, { by, type, past }: Order) => {
  const space = after.indexOf(' ');

  return sql`(${by}, ${organizations.id}) ${past} (${after.slice(space + 1)}::${type}, ${after.slice(0, space)})`;
};

const countWhere = (where: SQL | undefined) =>
  withSystem('every workspace', async (tx) => {
    const [found] = await tx
      .select({ total: count() })
      .from(organizations)
      .leftJoin(entitlements, eq(entitlements.orgId, organizations.id))
      .where(where);

    return found?.total ?? 0;
  });

export const listWorkspaces = async ({
  search,
  ids,
  show,
  order = 'name',
  after,
  limit,
}: WorkspaceSearch = {}) => {
  const size = Math.min(limit ?? PAGE, PAGE_MAX);
  const term = search?.trim();

  const asked = and(
    term ? matching(term) : undefined,
    ids && inArray(organizations.id, ids),
    show && SHOWN[show],
  );

  const [found, total] = await Promise.all([
    rowsWhere(
      and(asked, after ? following(after, ORDERS[order]) : undefined),
      size + 1,
      ORDERS[order],
    ),
    countWhere(asked),
  ]);

  const page = found.slice(0, size);
  const last = page.at(-1);

  return {
    rows: page.map(({ row }) => row),
    next: found.length > size && last ? `${last.row.orgId} ${last.at}` : null,
    total,
  };
};

export const getWorkspace = async (orgId: string) =>
  (await rowsWhere(eq(organizations.id, orgId), 1, ORDERS.name))[0]?.row ?? null;

/** Those whose emails stopped by themselves, the longest first. */
const haltedIn = (tx: Db) =>
  tx
    .select({ orgId: organizations.id, name: organizations.name, haltedAt: emailRamps.haltedAt })
    .from(emailRamps)
    .innerJoin(organizations, eq(organizations.id, emailRamps.orgId))
    .leftJoin(entitlements, eq(entitlements.orgId, organizations.id))
    .where(
      and(
        SHOWN.active,
        isNotNull(emailRamps.haltedAt),
        config.email.managed ? undefined : eq(emailRamps.enabled, true),
      ),
    )
    .orderBy(emailRamps.haltedAt)
    .limit(HALTED_MAX);

export const workspaceTotals: Workspaces['totals'] = ({ createdSince, usedSince }) =>
  withSystem('every workspace', async (tx) => {
    const [workspaces] = await tx
      .select({
        active: count(),
        created: sql<number>`count(*) filter (where ${gte(organizations.createdAt, createdSince)})::int`,
        used: sql<number>`count(*) filter (where ${gte(organizations.lastUsedAt, usedSince)})::int`,
      })
      .from(organizations)
      .leftJoin(entitlements, eq(entitlements.orgId, organizations.id))
      .where(SHOWN.active);

    const [members] = await tx
      .select({ people: count() })
      .from(users)
      .innerJoin(organizations, eq(organizations.id, users.orgId))
      .leftJoin(entitlements, eq(entitlements.orgId, organizations.id))
      .where(and(SHOWN.active, isPerson));

    const halted = await haltedIn(tx);

    return {
      active: workspaces?.active ?? 0,
      created: workspaces?.created ?? 0,
      used: workspaces?.used ?? 0,
      people: members?.people ?? 0,
      emailsHalted: halted.flatMap(({ haltedAt, ...workspace }) =>
        haltedAt ? [{ ...workspace, since: haltedAt.toISOString() }] : [],
      ),
    };
  });
