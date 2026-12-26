import type { InboxWorkspace, PersonalNotification } from '@erxes/core-contract';
import { messageOf } from '@erxes/core-contract/client';
import { IconBell, IconBellCheck } from '@tabler/icons-react';
import { Button, Empty, formatter, Spinner, useLoadOnScroll } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { Show } from './feed';
import { NotificationRow } from './NotificationRow';
import { useNotificationPages } from './useInbox';
import { useMovingRows } from './useMovingRows';

/** Nothing to show: nothing yet, or nothing left. */
export const InboxEmpty = ({ show }: { show: Show }) => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications' });
  const isRead = show === 'unread';

  return (
    <Empty>
      <Empty.Header>
        <Empty.Media variant="icon">{isRead ? <IconBellCheck /> : <IconBell />}</Empty.Media>
        <Empty.Title>
          {isRead ? t('all-read', 'You’re all caught up') : t('empty', 'No notifications')}
        </Empty.Title>
      </Empty.Header>
    </Empty>
  );
};

const useDayOf = () => {
  const { t, i18n } = useTranslation('common', { keyPrefix: 'notifications' });

  return (iso: string) => {
    const date = new Date(iso);
    const today = new Date();
    const yesterday = new Date();

    yesterday.setDate(today.getDate() - 1);

    if (date.toDateString() === today.toDateString()) return t('today', 'Today');

    if (date.toDateString() === yesterday.toDateString()) return t('yesterday', 'Yesterday');

    return formatter(i18n.language).date(
      date,
      date.getFullYear() === today.getFullYear() ? 'MMMM d' : 'PPP',
    );
  };
};

/** Notifications in the order given; with `days`, each day's under its name. */
export const NotificationRows = ({
  notifications,
  days,
  compact,
  onOpen,
}: {
  notifications: PersonalNotification[];
  days?: boolean;
  compact?: boolean;
  onOpen?: () => void;
}) => {
  const dayOf = useDayOf();
  const rows = useMovingRows(notifications);

  return (
    <ul>
      {rows.map(({ item, arriving, leaving }, index) => {
        const before = rows[index - 1]?.item;
        const day = dayOf(item.createdAt);

        return (
          <li
            key={item.id}
            className="moving-row"
            data-arriving={arriving || undefined}
            data-leaving={leaving || undefined}
          >
            <div>
              {days && (!before || dayOf(before.createdAt) !== day) && (
                <h3 className="px-3 pt-4 pb-1 text-xs font-medium text-muted-foreground">{day}</h3>
              )}
              <NotificationRow notification={item} compact={compact} onOpen={onOpen} />
            </div>
          </li>
        );
      })}
    </ul>
  );
};

/** Every notification of one workspace, or of one inbox in it; the next ones load on the way down. */
export const WorkspaceNotifications = ({
  workspace,
  source,
  show,
  compact,
  onOpen,
}: {
  workspace: InboxWorkspace;
  source?: string;
  show: Show;
  compact?: boolean;
  onOpen?: () => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'query-state' });

  const pages = useNotificationPages(
    { orgId: workspace.orgId, source },
    show,
    source ? undefined : workspace.notifications,
  );

  const sentinel = useLoadOnScroll(pages);

  if (pages.isPending) return <Spinner area="lg" />;

  // One that fails while rows are on screen leaves them: the next signal reads them again.
  if (pages.isLoadingError) {
    return (
      <div role="alert" className="flex flex-col items-center gap-2 px-4 py-10 text-center text-sm">
        <p className="text-destructive-text">{messageOf(pages.error)}</p>
        <Button variant="outline" size="sm" onClick={() => void pages.refetch()}>
          {t('retry')}
        </Button>
      </div>
    );
  }

  const notifications = pages.data.pages.flatMap((page) => page.data);

  if (!notifications.length) return <InboxEmpty show={show} />;

  return (
    <>
      <NotificationRows
        notifications={notifications}
        days={!compact}
        compact={compact}
        onOpen={onOpen}
      />
      {pages.hasNextPage && (
        <div ref={sentinel} className="flex h-10 items-center justify-center">
          {pages.isFetchingNextPage && <Spinner size="sm" />}
        </div>
      )}
    </>
  );
};
