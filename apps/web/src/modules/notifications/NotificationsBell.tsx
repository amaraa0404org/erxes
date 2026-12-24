import { IconBell } from '@tabler/icons-react';
import { Button, Popover, Spinner } from 'erxes-ui';
import { Suspense, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { lazyNamed } from '~/lib/lazyNamed';
import { useLiveMode } from '~/lib/live';
import { useCoreTabSide } from '~/modules/navigation/coreTabSide';
import { CoreTabTooltip } from '~/modules/navigation/CoreTabTooltip';
import {
  ALL_WORKSPACES,
  targetsInScope,
  type WorkspaceScope,
} from '~/modules/workspaces/crossWorkspace';
import { useWorkspaceTargets } from '~/modules/workspaces/useWorkspaceTargets';
import { shownCount } from './BellHeader';
import type { NotificationTab } from './NotificationTabs';
import { reachesHere, useWorkspaceUnreadCounts } from './workspaceNotifications';

// Loaded when the bell first opens: the top bar is in every page's shell.
const HerePanel = lazyNamed(() => import('./HereBellPanel'), 'HerePanel');
const WorkspacesBellPanel = lazyNamed(() => import('./WorkspacesBellPanel'), 'WorkspacesBellPanel');

const WorkspaceScopePicker = lazyNamed(
  () =>
    import('~/modules/workspaces/crossWorkspaceScope').then(({ WorkspaceScopePicker: Picker }) => ({
      WorkspaceScopePicker: Picker,
    })),
  'WorkspaceScopePicker',
);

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
          className="absolute right-0.5 bottom-0.5 size-1.5 rounded-full bg-warning"
          title={t('polling', 'Live updates paused; refreshing every 30 seconds')}
        />
      )}
      {/* Red text's shade, with the page's colour on it, reads at this size in both themes. */}
      {count > 0 && (
        <span className="absolute top-0.5 right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-destructive-text px-1 text-3xs leading-none font-semibold text-background ring-2 ring-sidebar group-data-[framed=true]/layout:ring-transparent">
          {shownCount(count)}
        </span>
      )}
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

  const picker = open && targets && targets.length > 1 && (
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
              size="icon-lg"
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
        <Suspense fallback={<Spinner size="sm" className="my-6" />}>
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
        </Suspense>
      </Popover.Content>
    </Popover>
  );
};
