import { IconBell } from '@tabler/icons-react';
import { Button, Popover, Spinner } from 'erxes-ui';
import { useAtom } from 'jotai';
import { Suspense, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { lazyNamed } from '~/lib/lazyNamed';
import { useLiveMode, usePersonLiveMode } from '~/lib/live';
import { useCoreTabSide } from '~/modules/navigation/coreTabSide';
import { CoreTabTooltip } from '~/modules/navigation/CoreTabTooltip';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { bellOpenState } from './bellState';
import { shownCount, useUnread } from './useInbox';

// Loaded when the bell first opens: the top bar is in every page's shell.
const BellPanel = lazyNamed(() => import('./BellPanel'), 'BellPanel');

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
  const personal = useWorkspaces()?.personal === true;
  const [ofWorkspace, ofPerson] = [useLiveMode(), usePersonLiveMode()];
  const mode = personal ? ofPerson : ofWorkspace;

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
        <span className="absolute top-0.5 left-1/2 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-destructive-text px-0.5 text-3xs leading-none font-semibold text-background ring-2 ring-sidebar group-data-[framed=true]/layout:ring-transparent">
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
 * The person's bell, the same in every workspace and on Profile: what is unread in all of them
 * and the invitations waiting, and in its panel the newest of each.
 */
export const NotificationsBell = () => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications' });
  const [open, setOpen] = useAtom(bellOpenState);
  const side = useCoreTabSide();
  const { total } = useUnread();
  const label = useBellLabel(total);

  useUnreadTitle(total);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <CoreTabTooltip label={t('title', 'Notifications')}>
        <Popover.Trigger
          render={
            <Button
              type="button"
              size="icon-lg"
              variant="nav"
              aria-label={label}
              className="relative shrink-0"
            />
          }
        >
          <IconBell className="size-4" />
          <BellIndicators count={total} />
        </Popover.Trigger>
      </CoreTabTooltip>
      <Popover.Content
        align="end"
        side={side}
        variant="flush"
        className="w-108 max-w-(--available-width)"
        aria-label={t('title', 'Notifications')}
      >
        <Suspense fallback={<Spinner size="sm" className="my-6" />}>
          {open && <BellPanel onLeave={() => setOpen(false)} />}
        </Suspense>
      </Popover.Content>
    </Popover>
  );
};
