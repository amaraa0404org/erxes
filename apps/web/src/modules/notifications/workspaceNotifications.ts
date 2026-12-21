import type { Notification } from '@erxes/core-contract';
import { messageOf } from '@erxes/core-contract/client';
import {
  skipToken,
  useInfiniteQuery,
  useMutation,
  useQueries,
  useQueryClient,
} from '@tanstack/react-query';
import { useToast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { liveOptions } from '~/lib/live';
import {
  CROSS_KEY,
  crossWorkspaceKey,
  forgetRefusedWorkspace,
  useForgetRefused,
  type WorkspaceTarget,
} from '~/modules/workspaces/crossWorkspace';
import { useUnreadCounts } from './useNotifications';

/** A notification as a list shows it: with its organisation when the list spans several. */
export type ListedNotification = Notification & { workspace?: WorkspaceTarget };

const PAGE_SIZE = 20;

/** Where each organisation's list goes on: its cursor, or null when it has no more. */
type Cursors = Record<string, string | null>;

/** Every organisation from its newest. */
const FIRST_PAGE: Cursors = {};

interface MergedPage {
  items: { orgId: string; notification: Notification }[];
  cursors: Cursors;
  failures: { orgId: string; error: unknown }[];
}

/** Another organisation's unread count: its changes aren't pushed to this tab, so it polls. */
const unreadCountOptions = (target: WorkspaceTarget) =>
  target.api.notifications.unreadCount.queryOptions({
    input: {},
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    retry: false,
  });

/** Whether `targets` take in this tab's organisation: always without them, never on `/profile`. */
export const reachesHere = (targets: WorkspaceTarget[] | null) =>
  !targets || targets.some(({ current }) => current);

/**
 * Unread notifications in each organisation and in all of them. This tab's organisation counts
 * as the bell always has; another's refreshes every minute and on focus. A page outside every
 * organisation counts nothing of its own.
 */
export const useWorkspaceUnreadCounts = (targets: WorkspaceTarget[] | null) => {
  const here = useUnreadCounts(reachesHere(targets));
  const others = (targets ?? []).filter(({ current }) => !current);
  const queries = useQueries({ queries: others.map(unreadCountOptions) });

  useForgetRefused(others.map(({ orgId }, index) => ({ orgId, error: queries[index]?.error })));

  const byOrg: Record<string, number> = {};

  for (const target of targets ?? []) byOrg[target.orgId] = target.current ? here.count : 0;

  others.forEach(({ orgId }, index) => {
    byOrg[orgId] = queries[index]?.data?.count ?? 0;
  });

  const total = Object.values(byOrg).reduce((sum, count) => sum + count, 0);

  return { ...here, total: targets ? total : here.count, byOrg };
};

/** One page from every organisation that has more, each failing on its own. */
const fetchMergedPage = async (
  targets: WorkspaceTarget[],
  cursors: Cursors,
  unread: boolean,
  important: boolean,
) => {
  const page: MergedPage = { items: [], cursors: {}, failures: [] };

  await Promise.all(
    targets.map(async ({ orgId, api }) => {
      const cursor = cursors[orgId];

      page.cursors[orgId] = null;

      if (cursor === null) return;

      try {
        const result = await api.notifications.list.call({
          limit: PAGE_SIZE,
          cursor,
          direction: 'forward',
          cursorMode: 'exclusive',
          unread: unread ? 'true' : undefined,
          priority: important ? 'high' : undefined,
        });

        page.items.push(...result.data.map((notification) => ({ orgId, notification })));
        page.cursors[orgId] =
          result.pageInfo.hasNextPage && result.pageInfo.endCursor
            ? result.pageInfo.endCursor
            : null;
      } catch (error) {
        page.failures.push({ orgId, error });
      }
    }),
  );

  return page;
};

/**
 * Every loaded notification, newest first, down to the oldest one every organisation with more
 * has passed: one that might still be followed by a newer one from another waits for its page.
 */
export const mergeNotificationPages = (pages: MergedPage[]) => {
  const last = pages.at(-1)?.cursors ?? {};
  const all = pages.flatMap((page) => page.items);
  const oldest = new Map<string, string>();

  for (const { orgId, notification } of all) {
    const seen = oldest.get(orgId);

    if (!seen || notification.createdAt < seen) oldest.set(orgId, notification.createdAt);
  }

  const cutoff = Object.entries(last)
    .filter(([, cursor]) => cursor !== null)
    .map(([orgId]) => oldest.get(orgId) ?? '')
    .reduce((highest, each) => (each > highest ? each : highest), '');

  return all
    .filter(({ notification }) => notification.createdAt >= cutoff)
    .toSorted((a, b) => b.notification.createdAt.localeCompare(a.notification.createdAt));
};

/**
 * The notifications of every one of `targets`, newest first, each with its organisation; the
 * next ones load as the list scrolls. An organisation that fails shows why; one that refuses
 * this session leaves the list.
 */
export const useWorkspaceNotificationList = ({
  targets,
  unread,
  important = false,
  enabled,
}: {
  targets: WorkspaceTarget[];
  unread: boolean;
  important?: boolean;
  enabled: boolean;
}) => {
  const query = useInfiniteQuery({
    queryKey: [crossWorkspaceKey('inbox', targets), { unread, important }],
    queryFn: enabled
      ? ({ pageParam }: { pageParam: Cursors }) =>
          fetchMergedPage(targets, pageParam, unread, important)
      : skipToken,
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (page: MergedPage) =>
      Object.values(page.cursors).some((cursor) => cursor !== null) ? page.cursors : undefined,
    ...liveOptions(['inbox']),
    refetchInterval: 30_000,
  });

  const pages = query.data?.pages ?? [];
  const failures = pages.at(-1)?.failures ?? [];
  const byId = new Map(targets.map((target) => [target.orgId, target]));

  useForgetRefused(failures);

  const failed = failures.flatMap(({ orgId, error }) => {
    const target = byId.get(orgId);

    return target ? [`${target.name}: ${messageOf(error)}`] : [];
  });

  return {
    notifications: mergeNotificationPages(pages).flatMap(({ orgId, notification }) => {
      const workspace = byId.get(orgId);

      return workspace ? [{ ...notification, workspace }] : [];
    }),
    loading: query.isPending && enabled,
    error: query.error,
    /** Why an organisation's notifications are missing, one line each. */
    failed,
    hasMore: query.hasNextPage,
    loadingMore: query.isFetchingNextPage,
    loadMore: () => void query.fetchNextPage(),
  };
};

/** Marks everything read in each of `targets`, in its own organisation. */
export const useMarkAllRead = () => {
  const client = useQueryClient();
  const { toast } = useToast();
  const { t } = useTranslation('crossWorkspace');

  return useMutation({
    mutationFn: (targets: WorkspaceTarget[]) =>
      Promise.allSettled(
        targets.map(async (target) => {
          try {
            return await target.api.notifications.markRead.call({});
          } catch (error) {
            if (!forgetRefusedWorkspace(client, target.orgId, error)) throw error;

            return { updated: 0 };
          } finally {
            void client.invalidateQueries({ queryKey: target.api.notifications.key() });
          }
        }),
      ),
    onSettled: (results) => {
      void client.invalidateQueries({ queryKey: [[CROSS_KEY, 'inbox']] });

      const failed = results?.find((result) => result.status === 'rejected');

      if (failed) {
        toast({
          variant: 'destructive',
          title: t('mark-failed', 'Some workspaces were not marked read'),
          description: messageOf(failed.reason),
        });
      }
    },
  });
};
