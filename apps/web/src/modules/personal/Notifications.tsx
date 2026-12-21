import { IconAdjustments, IconBell, IconBuilding, IconChecks } from '@tabler/icons-react';
import { Badge, Button, cn, Empty, Label, Switch } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { NotificationList } from '~/modules/notifications/NotificationList';
import { type NotificationTab, NotificationTabs } from '~/modules/notifications/NotificationTabs';
import { CORE_INBOX_ENTRY } from '~/modules/notifications/useNotifications';
import {
  useMarkAllRead,
  useWorkspaceNotificationList,
  useWorkspaceUnreadCounts,
} from '~/modules/notifications/workspaceNotifications';
import {
  ALL_WORKSPACES,
  targetsInScope,
  type WorkspaceScope,
  type WorkspaceTarget,
} from '~/modules/workspaces/crossWorkspace';
import { useWorkspaceTargets } from '~/modules/workspaces/useWorkspaceTargets';
import { WorkspaceBadge } from '~/modules/workspaces/WorkspaceBadge';
import { PROFILE_SURFACE, ProfileSection } from './ProfileSection';

/** Horizontal workspace scope chips with per-workspace unread counts. */
const WorkspaceFilterStrip = ({
  targets,
  scope,
  total,
  byOrg,
  onScope,
}: {
  targets: WorkspaceTarget[];
  scope: WorkspaceScope;
  total: number;
  byOrg: Record<string, number>;
  onScope: (next: WorkspaceScope) => void;
}) => {
  const { t } = useTranslation('personal');

  if (targets.length <= 1) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Button
        type="button"
        size="sm"
        variant={scope === ALL_WORKSPACES ? 'secondary' : 'outline'}
        aria-pressed={scope === ALL_WORKSPACES}
        onClick={() => onScope(ALL_WORKSPACES)}
      >
        {t('allWorkspaces')}
        {total > 0 && (
          <Badge variant="muted" size="sm" aria-hidden="true">
            {total}
          </Badge>
        )}
      </Button>
      {targets.map((target) => {
        const count = byOrg[target.orgId] ?? 0;
        const selected = scope === target.orgId;

        return (
          <Button
            key={target.orgId}
            type="button"
            size="sm"
            variant={selected ? 'secondary' : 'outline'}
            aria-pressed={selected}
            onClick={() => onScope(target.orgId)}
          >
            <WorkspaceBadge name={target.name} size="sm" />
            <span className="max-w-40 truncate">{target.name}</span>
            {count > 0 && (
              <Badge variant="muted" size="sm" aria-hidden="true">
                {count}
              </Badge>
            )}
          </Button>
        );
      })}
    </div>
  );
};

/** Empty state when the person has no workspaces connected yet. */
const NoWorkspaceInbox = () => {
  const { t } = useTranslation('personal');

  return (
    <Empty variant="outline">
      <Empty.Header>
        <Empty.Media variant="icon">
          <IconBuilding />
        </Empty.Media>
        <Empty.Title>{t('empty')}</Empty.Title>
        <Empty.Description>{t('notificationsNoWorkspaces')}</Empty.Description>
        <Button
          variant="outline"
          size="sm"
          className="mt-2"
          nativeButton={false}
          render={<Link to={paths.personal.workspaces} />}
        >
          {t('spaces')}
        </Button>
      </Empty.Header>
    </Empty>
  );
};

/** Filter tabs, Important-only toggle, Mark all read and Settings shortcut. */
const InboxToolbar = ({
  tab,
  onTab,
  unread,
  important,
  onImportant,
  marking,
  onMarkAll,
}: {
  tab: NotificationTab;
  onTab: (next: NotificationTab) => void;
  unread: number;
  important: boolean;
  onImportant: (next: boolean) => void;
  marking: boolean;
  onMarkAll: () => void;
}) => {
  const { t } = useTranslation('personal');
  const { t: common } = useTranslation('common', { keyPrefix: 'notifications' });
  const importantId = useId();

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-4 py-2">
      <NotificationTabs value={tab} onChange={onTab} unread={unread} />
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <Switch id={importantId} checked={important} onCheckedChange={onImportant} />
          <Label htmlFor={importantId} variant="option">
            {t('importantOnly')}
          </Label>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!unread || marking}
          onClick={onMarkAll}
        >
          <IconChecks />
          {common('mark-all-read', 'Mark all read')}
        </Button>
        <Button
          variant="outline"
          size="sm"
          nativeButton={false}
          render={<Link to={paths.personal.preferences} />}
        >
          <IconAdjustments />
          {t('notificationSettings')}
        </Button>
      </div>
    </div>
  );
};

/** `/profile/notifications`: unified cross-workspace inbox with workspace & importance filters. */
export const NotificationsPage = () => {
  const { t } = useTranslation('personal');
  const [tab, setTab] = useState<NotificationTab>('all');
  const [scope, setScope] = useState<WorkspaceScope>(ALL_WORKSPACES);
  const [important, setImportant] = useState(false);

  const targets = useWorkspaceTargets() ?? [];
  const counts = useWorkspaceUnreadCounts(targets);
  const inScope = targetsInScope(targets, scope);
  const unreadInScope = inScope.reduce((sum, { orgId }) => sum + (counts.byOrg[orgId] ?? 0), 0);
  const markAll = useMarkAllRead();

  const list = useWorkspaceNotificationList({
    targets: inScope,
    unread: tab === 'unread',
    important,
    enabled: inScope.length > 0,
  });

  return (
    <ProfileSection
      to={paths.personal.notifications}
      title={t('notifications')}
      icon={IconBell}
      help={t('notificationsHelp')}
    >
      {targets.length === 0 ? (
        <NoWorkspaceInbox />
      ) : (
        <>
          <WorkspaceFilterStrip
            targets={targets}
            scope={scope}
            total={counts.total}
            byOrg={counts.byOrg}
            onScope={setScope}
          />
          <section className={cn(PROFILE_SURFACE, 'overflow-hidden')}>
            <InboxToolbar
              tab={tab}
              onTab={setTab}
              unread={unreadInScope}
              important={important}
              onImportant={setImportant}
              marking={markAll.isPending}
              onMarkAll={() => markAll.mutate(inScope)}
            />
            {list.failed.map((line) => (
              <output
                key={line}
                className="block border-b border-border/70 px-4 py-2 text-xs text-destructive-text"
              >
                {line}
              </output>
            ))}
            <div className="p-2">
              <NotificationList
                {...list}
                inboxes={[CORE_INBOX_ENTRY]}
                unreadOnly={tab === 'unread'}
              />
            </div>
          </section>
        </>
      )}
    </ProfileSection>
  );
};
