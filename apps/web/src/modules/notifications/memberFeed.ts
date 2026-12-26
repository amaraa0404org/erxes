import {
  INBOX_NEWEST,
  type Notification,
  type NotificationSource,
  type PersonalNotification,
  UNREAD_MAX,
} from '@erxes/core-contract';
import { memberQueries, orpc } from '@erxes/core-contract/client';
import { NotificationText } from '@erxes/core-contract/pluginTranslations';
import type { QueryClient } from '@tanstack/react-query';
import { memberName } from 'erxes-ui';
import type { i18n as I18n } from 'i18next';
import { liveOptions } from '~/lib/live';
import { pluginLabel } from '~/lib/members';
import { pluginsQuery, pluginTranslationsReady } from '~/modules/plugins/pluginText';
import type { Workspace } from '~/modules/workspaces/workspaces';
import { type Feed, filtersOf, type Show } from './feed';

/** erxes' own inbox; every plugin has one under its name. */
export const CORE_INBOX = 'core';

const { list, unreadCount, settings, markRead, remove } = orpc.notifications;

/** Where the feed reads from, and the language it says it in. */
interface Reader {
  client: QueryClient;
  i18n: I18n;
  language: string;
}

type Here = Pick<Workspace, 'orgId' | 'name' | 'logoUrl'>;

const words = { nsSeparator: false, keySeparator: false } as const;

/** The plugins' names and icons in the member's language, once their translations are in place. */
const pluginsIn = async ({ client, i18n }: Reader) => {
  await pluginTranslationsReady(client, i18n);

  const installed = client.getQueryData(pluginsQuery().queryKey)?.data ?? [];
  const manifests = new Map(installed.map(({ name, manifest }) => [name, manifest]));

  return (name: string) => {
    const manifest = manifests.get(name);
    const title = manifest?.title ?? pluginLabel(name);

    return {
      name: i18n.t(title, { ...words, ns: name, defaultValue: title }),
      icon: manifest?.frame?.pages[0]?.icon ?? null,
    };
  };
};

/**
 * What a plugin wrote, in the member's language when it sent `data.text`: its English text is
 * looked up in the plugin's namespace and takes the values it came with. Else as sent.
 */
const saidBy = ({ source, title, body, data }: Notification, i18n: I18n) => {
  const text = NotificationText.safeParse(data.text);

  if (source === CORE_INBOX || !text.success) return { title, body };

  const { values } = text.data;

  // As `replace`, so a value named `ns` or `lng` fills its place and is never an option.
  const say = (line: string) =>
    i18n.t(line, { ...words, ns: source, defaultValue: line, replace: values });

  return { title: say(text.data.title), body: text.data.body ? say(text.data.body) : body };
};

/** The rows with who and what sent them, as an account's feed has them from the server. */
const withSenders = async (
  reader: Reader,
  orgId: string,
  rows: Notification[],
): Promise<PersonalNotification[]> => {
  const senders = rows.flatMap((row) =>
    row.actorType === 'user' && row.actorId ? [row.actorId] : [],
  );

  const [people, pluginOf] = await Promise.all([
    senders.length
      ? reader.client.query(memberQueries.byIds([...new Set(senders)].toSorted()))
      : { data: [] },
    // Without one there is nothing to wait for.
    rows.some(({ source }) => source !== CORE_INBOX) ? pluginsIn(reader) : null,
  ]);

  return rows.map((row) => {
    const actor = people.data.find(({ id }) => row.actorType === 'user' && id === row.actorId);
    const plugin = row.source === CORE_INBOX ? null : pluginOf?.(row.source);

    return {
      ...row,
      ...saidBy(row, reader.i18n),
      orgId,
      actorName: actor ? memberName(actor) : null,
      actorAvatarUrl: actor?.avatarUrl ?? null,
      pluginName: plugin?.name ?? null,
      pluginIcon: plugin?.icon ?? null,
    };
  });
};

const unreadOf = (count = 0) => Math.min(count, UNREAD_MAX);

const settingsOf = ({ client }: Reader) =>
  client.query(settings.queryOptions({ staleTime: 60_000 }));

const readInbox = async (reader: Reader, here: Here | null, show: Show) => {
  const [{ count }, page, { browser }] = await Promise.all([
    unreadCount.call({}),
    list.call({
      ...filtersOf(show),
      limit: INBOX_NEWEST,
      direction: 'forward',
      cursorMode: 'exclusive',
    }),
    settingsOf(reader),
  ]);

  const orgId = here?.orgId ?? '';

  return {
    workspaces: [
      {
        orgId,
        name: here?.name ?? '',
        logoUrl: here?.logoUrl ?? null,
        unread: unreadOf(count),
        notifications: await withSenders(reader, orgId, page.data),
      },
    ],
    invitations: [],
    browser,
  };
};

/** erxes' own inbox, then those of the plugins that can notify or have. */
const readSources = async (reader: Reader): Promise<NotificationSource[]> => {
  const [{ bySource }, { groups }, pluginOf] = await Promise.all([
    unreadCount.call({}),
    settingsOf(reader),
    pluginsIn(reader),
  ]);

  const plugins = new Set([
    ...groups.filter(({ plugin }) => plugin).map(({ key }) => key),
    ...Object.keys(bySource).filter((source) => source !== CORE_INBOX),
  ]);

  return [
    { source: CORE_INBOX, name: null, icon: null, unread: unreadOf(bySource[CORE_INBOX]) },
    ...[...plugins]
      .map((source) => ({ source, ...pluginOf(source), unread: unreadOf(bySource[source]) }))
      .toSorted((a, b) => a.name.localeCompare(b.name)),
  ];
};

/**
 * The member's one inbox, on a server without accounts: `notifications.*`, with the senders and
 * plugins an account's feed names at the server read here.
 */
export const memberFeed = (reader: Reader, here: Here | null): Feed => {
  const { language } = reader;

  const keys = {
    inbox: [...unreadCount.key(), 'inbox'],
    list: list.key(),
    sources: [...unreadCount.key(), 'sources'],
  };

  return {
    inbox: (show) => ({
      queryKey: [...keys.inbox, show, language],
      queryFn: () => readInbox(reader, here, show),
    }),
    list: ({ source }, show) => ({
      queryKey: [...keys.list, source ?? null, show, language],
      queryFn: async ({ pageParam }) => {
        const page = await list.call({ ...pageParam, ...filtersOf(show), source });

        return { ...page, data: await withSenders(reader, here?.orgId ?? '', page.data) };
      },
    }),
    sources: () => ({
      queryKey: [...keys.sources, language],
      queryFn: () => readSources(reader),
    }),
    read: ({ organizationId: _organizationId, ...change }) => markRead.call(change),
    remove: ({ id }) => remove.call({ id }),
    keys,
    live: liveOptions(['inbox']),
  };
};
