import { IconBuilding } from '@tabler/icons-react';
import { Empty, ScrollArea } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import type { WorkspaceTarget } from '~/modules/workspaces/crossWorkspace';
import { BellHeader } from './BellHeader';
import { NotificationList } from './NotificationList';
import { type NotificationTab, NotificationTabs } from './NotificationTabs';
import { CORE_INBOX_ENTRY, type Inbox, useInboxes } from './useNotifications';
import { useMarkAllRead, useWorkspaceNotificationList } from './workspaceNotifications';

interface PanelProps {
  /** The organisations shown, this tab's first when it is among them. */
  targets: WorkspaceTarget[];
  unread: number;
  tab: NotificationTab;
  onTab: (tab: NotificationTab) => void;
  /** The organisation picker, beside the tabs. */
  picker: ReactNode;
  onLeave: () => void;
}

/** A person in no organisation yet: nothing can notify them. */
const NoWorkspaces = () => {
  const { t } = useTranslation('crossWorkspace');

  return (
    <Empty>
      <Empty.Header>
        <Empty.Media variant="icon">
          <IconBuilding />
        </Empty.Media>
        <Empty.Title>{t('no-notifications', 'No workspace notifications yet')}</Empty.Title>
        <Empty.Description>
          {t('no-notifications-description', 'Join or create a workspace to get updates here.')}
        </Empty.Description>
      </Empty.Header>
    </Empty>
  );
};

/**
 * The bell's panel for every organisation or another one: their notifications newest first,
 * each named by its organisation and changed there. Mark all read marks each one's. `inboxes`
 * name the plugins' inboxes.
 */
const ListPanel = ({
  targets,
  unread,
  tab,
  onTab,
  picker,
  onLeave,
  inboxes,
}: PanelProps & { inboxes: Inbox[] }) => {
  const list = useWorkspaceNotificationList({ targets, unread: tab === 'unread', enabled: true });
  const markAll = useMarkAllRead();
  // One organisation's full inbox opens there; several's, in this tab's.
  const [only] = targets.length === 1 ? targets : [];
  // Outside every organisation (`/profile`) only one organisation's inbox has an address.
  const away = !targets.some(({ current }) => current);

  return (
    <>
      <BellHeader
        unread={unread}
        marking={markAll.isPending}
        onMarkAll={() => markAll.mutate(targets)}
        inboxPath={away && !only ? paths.personal.notifications : paths.notifications}
        inboxIn={only}
        inboxShown={!away || targets.length > 0}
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
        {targets.length ? (
          <NotificationList
            {...list}
            inboxes={inboxes}
            unreadOnly={tab === 'unread'}
            onOpen={onLeave}
            compact
          />
        ) : (
          <NoWorkspaces />
        )}
      </ScrollArea>
    </>
  );
};

/** In an organisation: plugins answer under one name everywhere, so this tab's inboxes name theirs. */
const HereInboxesPanel = (props: PanelProps) => <ListPanel {...props} inboxes={useInboxes()} />;

/**
 * Several organisations' notifications. Outside every organisation (`/profile`) no plugin is
 * loaded, so erxes' own inbox is the only one named.
 */
export const WorkspacesBellPanel = (props: PanelProps & { here: boolean }) =>
  props.here ? (
    <HereInboxesPanel {...props} />
  ) : (
    <ListPanel {...props} inboxes={[CORE_INBOX_ENTRY]} />
  );
