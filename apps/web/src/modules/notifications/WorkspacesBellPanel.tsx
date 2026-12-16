import { ScrollArea } from 'erxes-ui';
import type { ReactNode } from 'react';
import { paths } from '~/lib/paths';
import type { WorkspaceTarget } from '~/modules/workspaces/crossWorkspace';
import { BellHeader } from './BellHeader';
import { NotificationList } from './NotificationList';
import { type NotificationTab, NotificationTabs } from './NotificationTabs';
import { useInboxes } from './useNotifications';
import { useMarkAllRead, useWorkspaceNotificationList } from './workspaceNotifications';

/**
 * The bell's panel for every organisation or another one: their notifications newest first,
 * each named by its organisation and changed there. Mark all read marks each one's.
 */
export const WorkspacesBellPanel = ({
  targets,
  unread,
  tab,
  onTab,
  picker,
  onLeave,
}: {
  /** The organisations shown, this tab's first when it is among them. */
  targets: WorkspaceTarget[];
  unread: number;
  tab: NotificationTab;
  onTab: (tab: NotificationTab) => void;
  /** The organisation picker, beside the tabs. */
  picker: ReactNode;
  onLeave: () => void;
}) => {
  const list = useWorkspaceNotificationList({ targets, unread: tab === 'unread', enabled: true });
  const markAll = useMarkAllRead();
  // Plugins answer under one name in every organisation, so this tab's inboxes name theirs.
  const inboxes = useInboxes();
  // One organisation's full inbox opens there; several's, in this tab's.
  const [only] = targets.length === 1 ? targets : [];

  return (
    <>
      <BellHeader
        unread={unread}
        marking={markAll.isPending}
        onMarkAll={() => markAll.mutate(targets)}
        inboxPath={paths.notifications}
        inboxIn={only}
        onLeave={onLeave}
      />
      <div className="flex items-stretch justify-between gap-2 border-b px-2">
        <NotificationTabs value={tab} onChange={onTab} unread={unread} />
        <div className="flex min-w-0 items-center">{picker}</div>
      </div>
      {list.failed.map((line) => (
        <output key={line} className="border-b px-3 py-1.5 text-xs text-destructive-text">
          {line}
        </output>
      ))}
      <ScrollArea className="max-h-112">
        <NotificationList
          {...list}
          inboxes={inboxes}
          unreadOnly={tab === 'unread'}
          onOpen={onLeave}
          compact
        />
      </ScrollArea>
    </>
  );
};
