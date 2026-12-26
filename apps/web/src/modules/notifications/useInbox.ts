import type {
  CursorQuery,
  InboxWorkspace,
  PersonalInbox,
  PersonalNotification,
} from '@erxes/core-contract';
import { UNREAD_MAX } from '@erxes/core-contract';
import { messageOf, orpc } from '@erxes/core-contract/client';
import {
  type InfiniteData,
  type QueryClient,
  type QueryKey,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useToast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { type CursorPage, forwardPaging } from '~/lib/cursorList';
import { savedOrderState, useSavedOrder } from '~/lib/savedOrder';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { type Feed, personFeed, type Place, type ReadChange, type Show } from './feed';
import { CORE_INBOX, memberFeed } from './memberFeed';

/** The person's feed when they have an account, else this member's one inbox. */
const useFeed = (): Feed => {
  const { i18n } = useTranslation();
  const client = useQueryClient();
  const state = useWorkspaces();
  const { language } = i18n;

  return state?.personal
    ? personFeed(language)
    : memberFeed({ client, i18n, language }, state?.current ?? null);
};

const newest = ({ notifications }: InboxWorkspace) => notifications[0]?.createdAt ?? '';

/** The workspace with the newest notification first; those with none keep their order after it. */
const newestFirst = (inbox: PersonalInbox): PersonalInbox => ({
  ...inbox,
  workspaces: inbox.workspaces.toSorted((a, b) => newest(b).localeCompare(newest(a))),
});

/**
 * The newest notifications by workspace, the unread counts and the invitations. Every reader of
 * `unread` (the bell, the menus, the popups) shares one query; it goes on in a hidden tab, which
 * still owes desktop alerts while changes are polled.
 */
export const useInbox = (show: Show = 'unread') => {
  const feed = useFeed();

  return useQuery({
    ...feed.inbox(show),
    ...feed.live,
    select: newestFirst,
    refetchOnWindowFocus: true,
    refetchIntervalInBackground: true,
  });
};

/** What waits for the person: unread in each workspace, and with the invitations in all. */
export const useUnread = () => {
  const { data } = useInbox();
  const workspaces = data?.workspaces ?? [];

  return {
    total:
      workspaces.reduce((sum, { unread }) => sum + unread, 0) + (data?.invitations.length ?? 0),
    byOrg: Object.fromEntries(workspaces.map(({ orgId, unread }) => [orgId, unread])),
  };
};

/** An unread count as the bell and the tab title show it: counting stops at 100. */
export const shownCount = (count: number) => (count >= UNREAD_MAX ? '99+' : String(count));

type Pages = InfiniteData<CursorPage<PersonalNotification>, CursorQuery>;

const paging = forwardPaging(20);

/** `place`'s notifications, 20 at a time. `start`, its newest, shows while the first page loads. */
export const useNotificationPages = (place: Place, show: Show, start?: PersonalNotification[]) => {
  const feed = useFeed();

  return useInfiniteQuery({
    ...feed.list(place, show),
    ...feed.live,
    ...paging,
    placeholderData: start?.length
      ? {
          pages: [
            {
              data: start,
              pageInfo: {
                hasNextPage: false,
                hasPreviousPage: false,
                startCursor: null,
                endCursor: null,
              },
            },
          ],
          pageParams: [paging.initialPageParam],
        }
      : undefined,
  });
};

/** The plugin inboxes in the order the member dragged them; erxes' own stays first. */
const inboxOrderState = savedOrderState('erxes:notifications:inbox-order');

export const useInboxOrder = () => useSavedOrder(inboxOrderState);

/** A workspace's inboxes, erxes' own first, then the plugins' as the member ordered them. */
export const useInboxSources = (orgId: string) => {
  const feed = useFeed();
  const order = useInboxOrder();
  const { data = [] } = useQuery({ ...feed.sources(orgId), ...feed.live });

  return [
    ...data.filter(({ source }) => source === CORE_INBOX),
    ...order.sort(
      data.filter(({ source }) => source !== CORE_INBOX),
      ({ source }) => source,
    ),
  ];
};

/** Reads every list and count of notifications again, whichever feed they are from. */
export const refreshNotifications = (client: QueryClient) => {
  const { inbox, notifications, notificationSources } = orpc.personal;

  for (const group of [inbox, notifications, notificationSources, orpc.notifications]) {
    void client.invalidateQueries({ queryKey: group.key() });
  }
};

type Rows = (rows: PersonalNotification[]) => PersonalNotification[];

/** Changes the rows of every cached list, and each workspace's count, before the server answers. */
const patch = (
  client: QueryClient,
  { inbox, list }: Feed['keys'],
  rows: Rows,
  unread: (workspace: InboxWorkspace) => number,
) => {
  const update = <T>(queryKey: QueryKey, change: (data: T) => T) => {
    // An answer already on its way holds the rows as they were.
    void client.cancelQueries({ queryKey });
    client.setQueriesData<T>({ queryKey }, (data) => data && change(data));
  };

  update<PersonalInbox>(inbox, (data) => ({
    ...data,
    workspaces: data.workspaces.map((workspace) => ({
      ...workspace,
      unread: unread(workspace),
      notifications: rows(workspace.notifications),
    })),
  }));
  update<Pages>(list, (data) => ({
    ...data,
    pages: data.pages.map((page) => ({ ...page, data: rows(page.data) })),
  }));
};

/** The count after `change`; one that stopped at 100, or an inbox's share, waits for the server. */
const countAfter =
  ({ organizationId, ids, source, read }: ReadChange) =>
  ({ orgId, unread }: InboxWorkspace) => {
    if (organizationId && organizationId !== orgId) return unread;

    if (!ids) return source ? unread : 0;

    if (unread >= UNREAD_MAX) return unread;

    return Math.min(UNREAD_MAX, Math.max(0, unread + (read ? -ids.length : ids.length)));
  };

const isIn = ({ organizationId, ids, source }: ReadChange, row: PersonalNotification) =>
  (!organizationId || organizationId === row.orgId) &&
  (!ids || ids.includes(row.id)) &&
  (!source || source === row.source);

/** Those marked unread in this tab, which are unread again but not news. */
export const unreadAgain = new Set<string>();

/** Mark read or unread, and remove. The lists change at once; a failure puts them back. */
export const useNotificationActions = () => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications' });
  const client = useQueryClient();
  const { toast } = useToast();
  const feed = useFeed();

  const handlers = {
    onSettled: () => refreshNotifications(client),
    onError: (error: Error) =>
      toast({
        variant: 'destructive',
        title: t('update-failed', 'Could not update notifications'),
        description: messageOf(error),
      }),
  };

  return {
    read: useMutation({
      ...handlers,
      mutationFn: feed.read,
      onMutate: (change: ReadChange) => {
        const readAt = change.read ? new Date().toISOString() : null;

        if (!change.read) for (const id of change.ids ?? []) unreadAgain.add(id);

        patch(
          client,
          feed.keys,
          (rows) => rows.map((row) => (isIn(change, row) ? { ...row, readAt } : row)),
          countAfter(change),
        );
      },
    }),
    remove: useMutation({
      ...handlers,
      mutationFn: ({ orgId, id }: PersonalNotification) =>
        feed.remove({ organizationId: orgId, id }),
      onMutate: ({ id, orgId, readAt }: PersonalNotification) =>
        patch(
          client,
          feed.keys,
          (rows) => rows.filter((row) => row.id !== id),
          (workspace) =>
            readAt
              ? workspace.unread
              : countAfter({ organizationId: orgId, ids: [id], read: true })(workspace),
        ),
    }),
  };
};
