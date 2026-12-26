import type { InboxWorkspace } from '@erxes/core-contract';
import { IconChecks, IconChevronDown } from '@tabler/icons-react';
import { Badge, Button, IconTip, Spinner } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { WorkspaceBadge } from '~/modules/workspaces/WorkspaceBadge';
import type { Show } from './feed';
import { NotificationRows } from './NotificationList';
import { shownCount, useNotificationActions, useNotificationPages } from './useInbox';

/** How many of its newest a workspace shows before the rest are opened. */
const FEW = 3;

/** Everything the workspace has, opened in place: 20 more at each press. */
const Opened = ({
  workspace,
  show,
  compact,
  onOpen,
  onClose,
}: {
  workspace: InboxWorkspace;
  show: Show;
  compact?: boolean;
  onOpen?: () => void;
  onClose: () => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications' });
  const { orgId, notifications } = workspace;
  const pages = useNotificationPages({ orgId }, show, notifications);
  const loaded = pages.data?.pages.flatMap((page) => page.data) ?? notifications;

  return (
    <div
      className="animate-appear motion-reduce:animate-none"
      style={{ '--appear-y': '-4px', '--appear-duration': '180ms' }}
    >
      <NotificationRows notifications={loaded} compact={compact} onOpen={onOpen} />
      <div className="flex gap-1 px-1">
        {pages.hasNextPage && (
          <Button
            variant="ghost"
            tone="muted"
            size="sm"
            disabled={pages.isFetchingNextPage}
            onClick={() => void pages.fetchNextPage()}
          >
            {pages.isFetchingNextPage ? <Spinner size="sm" /> : <IconChevronDown />}
            {t('show-more', 'Show more')}
          </Button>
        )}
        <Button variant="ghost" tone="muted" size="sm" onClick={onClose}>
          <IconChevronDown className="rotate-180" />
          {t('show-less', 'Show less')}
        </Button>
      </div>
    </div>
  );
};

/**
 * One workspace's notifications among others': its logo and name (which pick it alone), how many
 * are unread, and its newest few, with the rest opened in place.
 */
export const WorkspaceGroup = ({
  workspace,
  show,
  compact,
  onPick,
  onOpen,
}: {
  workspace: InboxWorkspace;
  show: Show;
  compact?: boolean;
  onPick: () => void;
  onOpen?: () => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications' });
  const { read } = useNotificationActions();
  const [opened, setOpened] = useState(false);
  const { orgId, name, logoUrl, unread, notifications } = workspace;
  const markAll = t('mark-workspace-read', { name, defaultValue: 'Mark {{name}} read' });

  return (
    <section aria-label={name} className="pb-2">
      <div className="sticky top-0 z-10 flex items-center gap-2 bg-background/95 px-3 py-1.5 backdrop-blur-sm">
        <button
          type="button"
          onClick={onPick}
          className="-ml-1 flex min-w-0 cursor-pointer items-center gap-2 rounded-md px-1 py-0.5 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/70"
        >
          <WorkspaceBadge name={name} logoUrl={logoUrl} orgId={orgId} size="sm" />
          <span className="truncate text-sm font-semibold">{name}</span>
        </button>
        {unread > 0 && (
          <>
            <Badge size="sm">{shownCount(unread)}</Badge>
            <IconTip label={markAll}>
              <Button
                variant="ghost"
                tone="muted"
                size="icon"
                className="-mr-1 ml-auto size-6"
                aria-label={markAll}
                onClick={() => read.mutate({ organizationId: orgId, read: true })}
              >
                <IconChecks />
              </Button>
            </IconTip>
          </>
        )}
      </div>
      <div className={compact ? 'px-1' : undefined}>
        {opened ? (
          <Opened
            workspace={workspace}
            show={show}
            compact={compact}
            onOpen={onOpen}
            onClose={() => setOpened(false)}
          />
        ) : (
          <>
            <NotificationRows
              notifications={notifications.slice(0, FEW)}
              compact={compact}
              onOpen={onOpen}
            />
            {notifications.length > FEW && (
              <div className="px-1">
                <Button variant="ghost" tone="muted" size="sm" onClick={() => setOpened(true)}>
                  <IconChevronDown />
                  {t('show-more', 'Show more')}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
};
