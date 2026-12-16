import { IconInbox } from '@tabler/icons-react';
import { ScrollArea, Select } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import { BellHeader } from './BellHeader';
import { NotificationList } from './NotificationList';
import { type NotificationTab, NotificationTabs } from './NotificationTabs';
import {
  type Inbox,
  useInboxes,
  useNotificationActions,
  useNotificationList,
} from './useNotifications';

/** Every inbox in the picker: none picked. Not a plugin name, which starts with a letter. */
const ALL_INBOXES = '*';

/** An inbox's icon, name and unread count, as the picker lists it. */
const InboxOption = ({
  icon: Icon,
  label,
  unread,
}: {
  icon: Inbox['icon'];
  label: string;
  /** The menu's count; the trigger leaves it out. */
  unread?: number;
}) => (
  <span className="flex w-full min-w-0 items-center gap-2">
    <Icon className="size-4 shrink-0 text-muted-foreground" />
    <span className="truncate">{label}</span>
    {Boolean(unread) && (
      <span className="ml-auto shrink-0 pl-3 text-xs text-muted-foreground tabular-nums">
        {unread && unread > 99 ? '99+' : unread}
      </span>
    )}
  </span>
);

/** Which inbox the panel shows: all of them, erxes' own or one plugin's, with their unread counts. */
const InboxPicker = ({
  inboxes,
  source,
  count,
  bySource,
  onChange,
}: {
  inboxes: Inbox[];
  source?: string;
  count: number;
  bySource: Record<string, number>;
  onChange: (source: string | undefined) => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications' });
  const picked = inboxes.find((inbox) => inbox.source === source);

  return (
    <Select
      value={source ?? ALL_INBOXES}
      onValueChange={(next) => onChange(next === ALL_INBOXES ? undefined : next)}
    >
      {/* The tabs beside it count the unread, so the trigger names the inbox alone. */}
      <Select.Trigger aria-label={t('inbox', 'Inbox')} className="w-auto max-w-48">
        <Select.Value>
          <InboxOption
            icon={picked?.icon ?? IconInbox}
            label={picked?.label ?? t('all-inboxes', 'All inboxes')}
          />
        </Select.Value>
      </Select.Trigger>
      <Select.Content align="end" className="min-w-52">
        <Select.Item value={ALL_INBOXES}>
          <InboxOption icon={IconInbox} label={t('all-inboxes', 'All inboxes')} unread={count} />
        </Select.Item>
        <Select.Separator />
        {inboxes.map((inbox) => (
          <Select.Item key={inbox.source} value={inbox.source}>
            <InboxOption
              icon={inbox.icon}
              label={inbox.label}
              unread={bySource[inbox.source] ?? 0}
            />
          </Select.Item>
        ))}
      </Select.Content>
    </Select>
  );
};

/**
 * This tab's organisation's inbox: one inbox (erxes, HR, …) or all of them. The bell loads it
 * when it first opens.
 */
export const HerePanel = ({
  count,
  bySource,
  tab,
  onTab,
  picked,
  onPick,
  picker,
  onLeave,
}: {
  count: number;
  bySource: Record<string, number>;
  tab: NotificationTab;
  onTab: (tab: NotificationTab) => void;
  /** The inbox picked, kept while the panel is closed. */
  picked?: string;
  onPick: (source: string | undefined) => void;
  picker?: ReactNode;
  onLeave: () => void;
}) => {
  const inboxes = useInboxes();
  // An inbox that left the list (its plugin removed, its last notification gone) is all of them.
  const source = inboxes.some((inbox) => inbox.source === picked) ? picked : undefined;
  const list = useNotificationList({ source, unread: tab === 'unread' });
  const unreadHere = source ? (bySource[source] ?? 0) : count;
  const { markRead } = useNotificationActions();

  return (
    <>
      <BellHeader
        unread={unreadHere}
        marking={markRead.isPending}
        onMarkAll={() => markRead.mutate({ source })}
        inboxPath={source ? paths.notificationSource(source) : paths.notifications}
        onLeave={onLeave}
      />
      <div className="flex items-stretch justify-between gap-2 border-b px-2">
        <NotificationTabs value={tab} onChange={onTab} unread={unreadHere} />
        <div className="flex min-w-0 items-center gap-1">
          {inboxes.length > 1 && (
            <InboxPicker
              inboxes={inboxes}
              source={source}
              count={count}
              bySource={bySource}
              onChange={onPick}
            />
          )}
          {picker}
        </div>
      </div>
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
