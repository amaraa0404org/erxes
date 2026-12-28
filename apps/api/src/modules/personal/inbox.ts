import { INBOX_NEWEST, UNREAD_MAX } from '@erxes/core-contract';
import {
  accounts,
  notifications,
  pluginInstallations,
  runAs,
  type Transaction,
  users,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import { and, count, eq, inArray, isNull, sql } from 'drizzle-orm';
import { workspaceUnavailable } from '~/http/requestedOrg';
import type { InputsOf } from '~/lib/inputs';
import { newestFirst } from '~/lib/keyset';
import {
  actorOf,
  listNotifications,
  markRead,
  matching,
  mine,
  removeNotification,
} from '~/modules/notifications/inbox.service';
import { invitationsFor } from './invitationList';
import { memberIn, openNow } from './openNow';
import { type Language, pluginsNamed, withPlugins } from './senders';
import type { Person } from './session';

type Inputs = InputsOf<'personal'>;

/** Each member's unread notifications, counted up to `UNREAD_MAX`. */
const unreadOf = async (tx: Transaction, memberIds: string[]) => {
  const capped = sql`select 1 from ${notifications} where ${notifications.userId} = member.id and ${notifications.readAt} is null limit ${UNREAD_MAX}`;

  const { rows } = await tx.execute<{ id: string; unread: number }>(
    sql`select member.id, (select count(*)::int from (${capped}) capped) as unread
      from jsonb_array_elements_text(${JSON.stringify(memberIds)}::jsonb) member(id)`,
  );

  return new Map(rows.map((row) => [row.id, row.unread]));
};

type Filters = Parameters<typeof matching>[0];

/** Each member's newest notifications, `INBOX_NEWEST` at most, read from their own end of the index. */
const newestOf = async (tx: Transaction, memberIds: string[], filters: Filters) => {
  const newest = tx
    .select()
    .from(notifications)
    .where(and(eq(notifications.userId, users.id), matching(filters)))
    .orderBy(...newestFirst(notifications.createdAt, notifications.id))
    .limit(INBOX_NEWEST)
    .as('newest');

  const rows = await tx
    .select({ ...newest._.selectedFields, ...actorOf.columns })
    .from(users)
    .innerJoinLateral(newest, sql`true`)
    .leftJoin(actorOf.table, actorOf.on(newest))
    .where(inArray(users.id, memberIds))
    .orderBy(...newestFirst(newest.createdAt, newest.id));

  return rows;
};

/** The person's notifications by workspace, and the invitations waiting for them. */
export const inboxOf = async (person: Person, { language, ...filters }: Inputs['inbox']) => {
  const open = await openNow(person);
  const memberIds = open.map((row) => row.userId);

  return withSystem('a person’s notifications', async (tx) => {
    const [account] = await tx
      .select({ browser: accounts.notifyInBrowser })
      .from(accounts)
      .where(eq(accounts.id, person.accountId))
      .limit(1);

    const unread = await unreadOf(tx, memberIds);
    const rows = await withPlugins(tx, await newestOf(tx, memberIds, filters), language);

    return {
      workspaces: open.map((row) => ({
        ...row,
        unread: unread.get(row.userId) ?? 0,
        notifications: rows.filter((item) => item.userId === row.userId),
      })),
      invitations: await invitationsFor(person),
      browser: account?.browser ?? false,
    };
  });
};

/** One workspace's notifications, newest first. */
export const notificationsIn = async (
  person: Person,
  { organizationId, language, ...query }: Inputs['notifications'],
) => {
  const member = await memberIn(person, organizationId);

  return withOrg(organizationId, (tx) =>
    runAs(member, async () => {
      const page = await listNotifications(tx, query, UNREAD_MAX);

      return { ...page, data: await withPlugins(tx, page.data, language) };
    }),
  );
};

/** erxes' own inbox in one workspace, and one for each plugin installed or that notified them. */
export const sourcesIn = async (person: Person, organizationId: string, language?: Language) => {
  const member = await memberIn(person, organizationId);

  return withOrg(organizationId, (tx) =>
    runAs(member, async () => {
      const found = await tx
        .select({
          source: notifications.source,
          unread: sql<number>`least(${count()} filter (where ${isNull(notifications.readAt)}), ${UNREAD_MAX})::int`,
        })
        .from(notifications)
        .where(mine())
        .groupBy(notifications.source);

      const installed = await tx
        .select({ source: pluginInstallations.plugin })
        .from(pluginInstallations)
        .where(eq(pluginInstallations.status, 'active'));

      const unread = new Map(found.map((row) => [row.source, row.unread]));

      const names = [...new Set([...installed.map((row) => row.source), ...unread.keys()])].filter(
        (name) => name !== 'core',
      );

      const plugins = await pluginsNamed(tx, names, { language });

      const data = names
        .map((source) => ({
          source,
          name: plugins.get(source)?.title ?? source,
          icon: plugins.get(source)?.icon ?? null,
          unread: unread.get(source) ?? 0,
        }))
        .toSorted((a, b) => a.name.localeCompare(b.name));

      return {
        data: [
          { source: 'core', name: null, icon: null, unread: unread.get('core') ?? 0 },
          ...data,
        ],
      };
    }),
  );
};

/** Marks notifications read or unread: some, a workspace's, or all of them. */
export const readIn = async (
  person: Person,
  { organizationId, ...input }: Inputs['readNotifications'],
) => {
  const open = (await openNow(person)).filter(
    (row) => !organizationId || row.orgId === organizationId,
  );

  if (organizationId && !open.length) throw workspaceUnavailable();

  return withSystem('a person’s notifications', (tx) =>
    markRead(
      tx,
      input,
      inArray(
        notifications.userId,
        open.map((row) => row.userId),
      ),
    ),
  );
};

export const removeIn = async (
  person: Person,
  { organizationId, id }: Inputs['removeNotification'],
) => {
  const member = await memberIn(person, organizationId);

  return withOrg(organizationId, (tx) => runAs(member, () => removeNotification(tx, id)));
};
