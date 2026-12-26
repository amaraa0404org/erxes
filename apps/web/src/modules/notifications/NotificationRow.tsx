import type { PersonalNotification } from '@erxes/core-contract';
import { IconChevronDown, IconTrash } from '@tabler/icons-react';
import { cn, lazyNamed, LoadingBoundary, RelativeDateDisplay } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { NotificationFace } from './NotificationFace';
import { useNotificationText } from './notificationText';
import { useNotificationActions } from './useInbox';
import { useIsHere, useOpenNotification } from './useOpenNotification';

/** Core's `*.updated` kinds carry `{ changes: { field: [before, after] } }`. */
const Changes = z.record(z.string(), z.tuple([z.unknown(), z.unknown()]));

const NotificationChanges = lazyNamed(() => import('./NotificationChanges'), 'NotificationChanges');

/** When it came, who sent it and through what, and whether it is important. */
const Meta = ({
  notification,
  sender,
  children,
}: {
  notification: PersonalNotification;
  /** Left out where the title says it. */
  sender?: string;
  children?: ReactNode;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications' });
  const { createdAt, pluginName, priority } = notification;
  const parts = [sender, pluginName].filter(Boolean);

  return (
    <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
      {priority === 'high' && (
        <span className="font-medium text-warning-text">{t('important', 'Important')}</span>
      )}
      <RelativeDateDisplay value={createdAt} render={<span className="relative" />}>
        <RelativeDateDisplay.Value value={createdAt} />
      </RelativeDateDisplay>
      {parts.map((part) => (
        <span key={part} className="flex min-w-0 items-center gap-1.5">
          <span aria-hidden>·</span>
          <span className="truncate">{part}</span>
        </span>
      ))}
      {children}
    </div>
  );
};

/** "2 changes", which opens and closes the list of them. */
const ChangesToggle = ({
  count,
  expanded,
  onToggle,
}: {
  count: number;
  expanded: boolean;
  onToggle: () => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications' });

  return (
    <button
      type="button"
      aria-expanded={expanded}
      className="relative inline-flex cursor-pointer items-center gap-0.5 text-primary-text hover:underline"
      onClick={onToggle}
    >
      {t('changes', { count })}
      <IconChevronDown
        className={cn(
          'size-3 transition-transform motion-reduce:transition-none',
          expanded && 'rotate-180',
        )}
      />
    </button>
  );
};

const ICON_BUTTON =
  'relative flex size-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-foreground/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/70 pointer-coarse:size-8';

/** Shown while the row is pointed at or holds the focus, and always where there is no pointer. */
const REVEALED =
  'opacity-0 transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100 pointer-coarse:opacity-100 motion-reduce:transition-none';

/** The dot that says it is unread, and marks it read or unread again; under it, remove. */
const RowActions = ({ notification }: { notification: PersonalNotification }) => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications' });
  const { read, remove } = useNotificationActions();
  const { id, orgId, readAt, priority } = notification;
  const isUnread = readAt === null;

  return (
    <div className="-my-0.5 -mr-1 flex shrink-0 flex-col items-center">
      <button
        type="button"
        className={ICON_BUTTON}
        aria-label={isUnread ? t('mark-read', 'Mark as read') : t('mark-unread', 'Mark as unread')}
        onClick={() => read.mutate({ organizationId: orgId, ids: [id], read: isUnread })}
      >
        <span
          className={cn(
            'size-2 rounded-full',
            isUnread
              ? priority === 'high'
                ? 'bg-warning'
                : 'bg-primary'
              : ['border border-muted-foreground', REVEALED],
          )}
        />
      </button>
      <button
        type="button"
        className={cn(ICON_BUTTON, REVEALED)}
        aria-label={t('remove', 'Remove')}
        onClick={() => remove.mutate(notification)}
      >
        <IconTrash className="size-3.5" />
      </button>
    </div>
  );
};

/**
 * One notification: who, what and when. The whole row opens it; the dot marks it read. On the
 * page (not `compact`) it reads in full and opens the changes it lists.
 */
export const NotificationRow = ({
  notification,
  compact,
  onOpen,
}: {
  notification: PersonalNotification;
  compact?: boolean;
  /** It opened something: the panel closes. */
  onOpen?: () => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications' });
  const { t: actor } = useTranslation('common', { keyPrefix: 'actor' });
  const { title, body } = useNotificationText()(notification);
  const [expanded, setExpanded] = useState(false);
  const open = useOpenNotification(onOpen);
  const isHere = useIsHere();

  const listed = Changes.safeParse(notification.data.changes).data ?? {};
  const changeCount = Object.keys(listed).length;
  // The panel has no room for them, and another workspace's owners and tags have no names here.
  const hasChanges = changeCount > 0 && !compact && isHere(notification);

  const isMember = notification.actorType === 'user';
  const sender = notification.actorName ?? actor('member', 'A team member');

  return (
    <article className="group/row relative flex gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-accent/60 has-[[data-open]:focus-visible]:bg-accent/60 motion-reduce:transition-none">
      <NotificationFace notification={notification} sender={sender} />
      <div className="min-w-0 flex-1">
        {/* The button's ::after covers the row; the controls beside it stay above. */}
        <button
          type="button"
          data-open
          data-leads-to={isHere(notification) ? (notification.link ?? undefined) : undefined}
          onClick={() => {
            open(notification);

            if (!notification.link && hasChanges) setExpanded((value) => !value);
          }}
          className={cn(
            'w-full cursor-pointer text-left text-sm leading-5 wrap-anywhere outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring/70 focus-visible:after:ring-inset',
            compact && 'line-clamp-2',
            notification.readAt === null ? 'font-semibold' : 'text-foreground/85',
          )}
        >
          {title}
          {notification.readAt === null && (
            <span className="sr-only">, {t('unread', 'Unread')}</span>
          )}
        </button>
        {body && (
          <p
            className={cn(
              'text-sm leading-5 wrap-anywhere text-muted-foreground',
              compact ? 'line-clamp-2' : 'whitespace-pre-line',
            )}
          >
            {body}
          </p>
        )}
        {hasChanges && expanded && (
          <LoadingBoundary fallback={null}>
            <NotificationChanges notification={notification} changes={listed} />
          </LoadingBoundary>
        )}
        <Meta
          notification={notification}
          sender={isMember && !title.includes(sender) ? sender : undefined}
        >
          {hasChanges && (
            <ChangesToggle
              count={changeCount}
              expanded={expanded}
              onToggle={() => setExpanded((value) => !value)}
            />
          )}
        </Meta>
      </div>
      <RowActions notification={notification} />
    </article>
  );
};
