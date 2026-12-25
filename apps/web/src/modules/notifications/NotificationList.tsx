import { IconBell } from '@tabler/icons-react';
import { memberQueries, memberQueriesOf, messageOf } from '@erxes/core-contract/client';
import { Empty, formatter, type Member, Spinner, useLoadOnScroll, useMembersById } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useActorLabel } from '~/modules/activity/useActorLabel';
import type { WorkspaceTarget } from '~/modules/workspaces/crossWorkspace';
import { NotificationItem } from './NotificationItem';
import type { Inbox } from './useNotifications';
import type { ListedNotification } from './workspaceNotifications';

const dayLabel = (iso: string, t: (key: string, fallback: string) => string, language: string) => {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date();

  yesterday.setDate(today.getDate() - 1);

  if (date.toDateString() === today.toDateString()) return t('today', 'Today');

  if (date.toDateString() === yesterday.toDateString()) return t('yesterday', 'Yesterday');

  return formatter(language).date(
    date,
    date.getFullYear() === today.getFullYear() ? 'MMMM d' : 'PPP',
  );
};

/** Consecutive notifications of one day, under that day's label. */
const groupByDay = (notifications: ListedNotification[], label: (iso: string) => string) => {
  const groups: { day: string; items: ListedNotification[] }[] = [];

  for (const notification of notifications) {
    const day = label(notification.createdAt);
    const last = groups.at(-1);

    if (last?.day === day) last.items.push(notification);
    else groups.push({ day, items: [notification] });
  }

  return groups;
};

const NotificationsEmpty = ({ unreadOnly }: { unreadOnly: boolean }) => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications' });

  return (
    <Empty>
      <Empty.Header>
        <Empty.Media variant="icon">
          <IconBell />
        </Empty.Media>
        <Empty.Title>
          {unreadOnly ? t('all-read', 'You’re all caught up') : t('empty', 'No notifications yet')}
        </Empty.Title>
        <Empty.Description>
          {t('empty-description', 'Updates from erxes and your plugins show up here.')}
        </Empty.Description>
      </Empty.Header>
    </Empty>
  );
};

interface ItemProps {
  notification: ListedNotification;
  inbox?: Inbox;
  onOpen?: () => void;
  compact?: boolean;
}

/** A notification with its sender, named from `members`. */
const SentItem = ({ members, ...props }: ItemProps & { members: Map<string, Member> }) => {
  const actorLabel = useActorLabel();
  const { actorType, actorId } = props.notification;

  return (
    <NotificationItem
      {...props}
      sender={actorLabel(actorType, actorId, members)}
      senderAvatar={actorType === 'user' && actorId ? members.get(actorId)?.avatarUrl : undefined}
    />
  );
};

/** Another organisation's notification: its sender is a member there, looked up there. */
const ElsewhereItem = ({ workspace, ...props }: ItemProps & { workspace: WorkspaceTarget }) => {
  const { actorType, actorId } = props.notification;

  const members = useMembersById(
    [actorType === 'user' ? actorId : null],
    memberQueriesOf(workspace.api),
  );

  return <SentItem {...props} members={members} />;
};

interface NotificationListProps {
  notifications: ListedNotification[];
  loading: boolean;
  error: Error | null;
  hasMore: boolean;
  loadingMore: boolean;
  loadMore: () => void;
  unreadOnly: boolean;
  inboxes?: Inbox[];
  onOpen?: () => void;
  compact?: boolean;
}

/**
 * Notifications grouped by day, with their senders, inboxes and (from several organisations)
 * organisations; the next 20 load as you scroll.
 */
const isHere = ({ workspace }: ListedNotification) => !workspace || workspace.current;

export const NotificationList = ({
  notifications,
  loading,
  error,
  hasMore,
  loadingMore,
  loadMore,
  unreadOnly,
  inboxes = [],
  onOpen,
  compact,
}: NotificationListProps) => {
  const { t, i18n } = useTranslation('common', { keyPrefix: 'notifications' });

  const members = useMembersById(
    notifications.map((item) => (item.actorType === 'user' && isHere(item) ? item.actorId : null)),
    memberQueries,
  );

  const sentinel = useLoadOnScroll({
    hasNextPage: hasMore,
    isFetchingNextPage: loadingMore,
    fetchNextPage: loadMore,
  });

  const inboxBySource = new Map(inboxes.map((inbox) => [inbox.source, inbox]));

  if (loading) return <Spinner area="lg" />;

  if (error) {
    return (
      <p className="px-4 py-10 text-center text-sm text-destructive-text">{messageOf(error)}</p>
    );
  }

  if (!notifications.length) return <NotificationsEmpty unreadOnly={unreadOnly} />;

  const groups = groupByDay(notifications, (iso) => dayLabel(iso, t, i18n.language));

  return (
    <div className="p-1">
      {groups.map((group) => (
        <section key={group.day}>
          {!compact && (
            <h3 className="sticky top-0 z-10 bg-background/95 px-3 pt-3 pb-1 text-xs font-semibold text-muted-foreground uppercase backdrop-blur">
              {group.day}
            </h3>
          )}
          <ul className="flex flex-col gap-0.5">
            {group.items.map((notification) => {
              const props = {
                notification,
                inbox: inboxBySource.get(notification.source),
                onOpen,
                compact,
              };

              const key = `${notification.workspace?.orgId ?? ''}:${notification.id}`;

              return notification.workspace && !notification.workspace.current ? (
                <ElsewhereItem key={key} {...props} workspace={notification.workspace} />
              ) : (
                <SentItem key={key} {...props} members={members} />
              );
            })}
          </ul>
        </section>
      ))}
      {hasMore && (
        <div ref={sentinel} className="flex h-8 items-center justify-center">
          {loadingMore && <Spinner size="sm" />}
        </div>
      )}
    </div>
  );
};
