import { paths } from '~/lib/paths';
import { IconBell, IconInbox } from '@tabler/icons-react';
import { Button, Popover, ScrollArea, Select } from 'erxes-ui';
import { type ReactNode, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLiveMode } from '~/lib/live';
import { useCoreTabSide } from '~/modules/navigation/coreTabSide';
import { CoreTabTooltip } from '~/modules/navigation/CoreTabTooltip';
import {
  ALL_WORKSPACES,
  targetsInScope,
  type WorkspaceScope,
} from '~/modules/workspaces/crossWorkspace';
import { useWorkspaceTargets } from '~/modules/workspaces/useWorkspaceTargets';
import { WorkspaceScopePicker } from '~/modules/workspaces/crossWorkspaceScope';
import { BellHeader, shownCount } from './BellHeader';
import { NotificationList } from './NotificationList';
import { type NotificationTab, NotificationTabs } from './NotificationTabs';
import {
  type Inbox,
  useInboxes,
  useNotificationActions,
  useNotificationList,
} from './useNotifications';
import { reachesHere, useWorkspaceUnreadCounts } from './workspaceNotifications';
import { WorkspacesBellPanel } from './WorkspacesBellPanel';

/** "(3) erxes": the unread count in the browser tab, as Slack and Gmail do. */
const useUnreadTitle = (count: number) => {
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\+?\) /, '');

    document.title = count ? `(${shownCount(count)}) ${base}` : base;
  }, [count]);
};

/** The unread count, and a dot while changes are polled instead of pushed. */
const BellIndicators = ({ count }: { count: number }) => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications' });
  const mode = useLiveMode();

  return (
    <>
      {/* Reconnecting, or the server can't listen: counts refresh every 30 s. */}
      {mode === 'polling' && (
        <span
          className="absolute bottom-1 right-1 size-1.5 rounded-full bg-warning"
          title={t('polling', 'Live updates paused; refreshing every 30 seconds')}
        />
      )}
      {/* Red text's shade, with the page's colour on it, reads at this size in both themes. */}
      {count > 0 && (
        <span className="absolute top-1 right-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-destructive-text px-1 text-3xs leading-none font-semibold text-background">
          {shownCount(count)}
        </span>
      )}
    </>
  );
};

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

/** This tab's organisation's inbox: one inbox (erxes, HR, …) or all of them. */
const HerePanel = ({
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

/** The bell's button: the count as the badge shows it, so a member can say what they see. */
const useBellLabel = (count: number) => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications' });

  return count
    ? t('title-unread', {
        count,
        shown: shownCount(count),
        defaultValue: 'Notifications, {{shown}} unread',
      })
    : t('title', 'Notifications');
};

/**
 * The top bar's inbox: unread count, the latest notifications from every
 * inbox (or one: erxes, HR, …), mark read, and the way to the full inbox. With linked
 * organisations it counts and lists all of them, or the one picked.
 */
export const NotificationsBell = () => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications' });
  const [open, setOpen] = useState(false);
  const side = useCoreTabSide();
  const [tab, setTab] = useState<NotificationTab>('all');
  const [scope, setScope] = useState<WorkspaceScope>(ALL_WORKSPACES);
  const [source, setSource] = useState<string | undefined>();
  const targets = useWorkspaceTargets();
  const counts = useWorkspaceUnreadCounts(targets);
  const inScope = targets ? targetsInScope(targets, scope) : [];
  // Outside every organisation (`/profile`) there is no inbox here to show.
  const here = reachesHere(targets);

  const hereOnly =
    here && (inScope.length === 0 || (inScope.length === 1 && inScope[0]?.current === true));

  const unreadInScope = inScope.reduce((sum, { orgId }) => sum + (counts.byOrg[orgId] ?? 0), 0);
  const leave = () => setOpen(false);
  const bellLabel = useBellLabel(counts.total);

  useUnreadTitle(counts.total);

  const picker = targets && targets.length > 1 && (
    <WorkspaceScopePicker
      targets={targets}
      value={scope}
      onChange={setScope}
      counts={counts.byOrg}
    />
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <CoreTabTooltip label={t('title', 'Notifications')}>
        <Popover.Trigger
          render={
            <Button
              type="button"
              size="icon"
              variant="nav"
              aria-label={bellLabel}
              className="relative shrink-0"
            />
          }
        >
          <IconBell className="size-4" />
          <BellIndicators count={counts.total} />
        </Popover.Trigger>
      </CoreTabTooltip>
      <Popover.Content align="end" side={side} variant="flush" className="w-104">
        {open && hereOnly && (
          <HerePanel
            count={counts.count}
            bySource={counts.bySource}
            tab={tab}
            onTab={setTab}
            picked={source}
            onPick={setSource}
            picker={picker}
            onLeave={leave}
          />
        )}
        {open && !hereOnly && (
          <WorkspacesBellPanel
            here={here}
            targets={inScope}
            unread={unreadInScope}
            tab={tab}
            onTab={setTab}
            picker={picker}
            onLeave={leave}
          />
        )}
      </Popover.Content>
    </Popover>
  );
};
