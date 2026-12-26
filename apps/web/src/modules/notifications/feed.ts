import type {
  CursorQuery,
  NotificationSource,
  PersonalInbox,
  PersonalNotification,
} from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import type { QueryKey } from '@tanstack/react-query';
import { LANGUAGES } from 'erxes-ui';
import type { CursorPage } from '~/lib/cursorList';
import type { liveOptions } from '~/lib/live';
import { personLiveOptions } from '~/lib/live';

/** What a list shows: everything, only the unread, only the important. */
export type Show = 'all' | 'unread' | 'important';

const FILTERS = {
  all: {},
  unread: { unread: 'true' },
  important: { priority: 'high' },
} as const;

/** One workspace's notifications, or one inbox's in it. */
export interface Place {
  orgId: string;
  /** `core`, or the plugin whose inbox it is. */
  source?: string;
}

/** What to mark read, or unread: some (`ids`), an inbox's, a workspace's, or everything. */
export interface ReadChange {
  organizationId?: string;
  ids?: string[];
  source?: string;
  read: boolean;
}

interface Read<T> {
  queryKey: QueryKey;
  queryFn: () => Promise<T>;
}

/**
 * Where notifications come from: the person's account, for every workspace of theirs
 * (`personFeed`), or on a server without accounts the member's one inbox (`memberFeed`). Both
 * answer in the same shape, with the sender's name and the words in the reader's language.
 */
export interface Feed {
  /** The newest of each workspace, the unread counts and the invitations. */
  inbox: (show: Show) => Read<PersonalInbox>;
  list: (
    place: Place,
    show: Show,
  ) => {
    queryKey: QueryKey;
    queryFn: (context: { pageParam: CursorQuery }) => Promise<CursorPage<PersonalNotification>>;
  };
  /** The inboxes of one workspace. */
  sources: (orgId: string) => Read<NotificationSource[]>;
  read: (change: ReadChange) => Promise<unknown>;
  remove: (item: { organizationId: string; id: string }) => Promise<unknown>;
  /** The start of every `inbox`, `list` and `sources` key. */
  keys: { inbox: QueryKey; list: QueryKey; sources: QueryKey };
  /** Refetches on the live signals; polls while they can't be pushed. */
  live: ReturnType<typeof liveOptions> | ReturnType<typeof personLiveOptions>;
}

/** The filters of `show`, as both sources take them. */
export const filtersOf = (show: Show) => FILTERS[show];

/** The signed-in person's notifications in every workspace, from their account. */
export const personFeed = (locale: string): Feed => {
  const language = LANGUAGES.find(({ code }) => code === locale)?.code;
  const { inbox, notifications, notificationSources } = orpc.personal;

  return {
    inbox: (show) => {
      const input = { ...filtersOf(show), language };

      return { queryKey: inbox.queryKey({ input }), queryFn: () => inbox.call(input) };
    },
    list: ({ orgId, source }, show) => {
      const input = { organizationId: orgId, source, ...filtersOf(show), language };

      return {
        queryKey: notifications.key({ type: 'infinite', input }),
        queryFn: ({ pageParam }) => notifications.call({ ...input, ...pageParam }),
      };
    },
    sources: (orgId) => {
      const input = { organizationId: orgId, language };

      return {
        queryKey: notificationSources.queryKey({ input }),
        queryFn: async () => (await notificationSources.call(input)).data,
      };
    },
    read: (change) => orpc.personal.readNotifications.call(change),
    remove: (item) => orpc.personal.removeNotification.call(item),
    keys: { inbox: inbox.key(), list: notifications.key(), sources: notificationSources.key() },
    live: personLiveOptions(['inbox', 'invitations', 'workspaces']),
  };
};
