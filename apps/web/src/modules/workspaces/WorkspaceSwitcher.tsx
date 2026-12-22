import { IconBuilding, IconSelector } from '@tabler/icons-react';
import { Popover, Spinner } from 'erxes-ui';
import { Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { lazyNamed } from '~/lib/lazyNamed';
import { CapsuleSegment } from '~/modules/navigation/CoreTabControls';
import { useCoreTabSide } from '~/modules/navigation/coreTabSide';
import { CoreTabTooltip } from '~/modules/navigation/CoreTabTooltip';
import { WorkspaceBadge } from './WorkspaceBadge';
import { useWorkspaces, type Workspace, workspaceInitials } from './workspaces';

// Loaded when the switcher first opens: the top bar is in every page's shell.
const WorkspaceSwitcherPanel = lazyNamed(
  () => import('./WorkspaceSwitcherPanel'),
  'WorkspaceSwitcherPanel',
);

/**
 * What the trigger shows: this tab's organisation as its tinted badge and name, or all of them
 * on Profile. A rail or a phone shows the badge alone.
 */
const TriggerFace = ({ current, compact }: { current: Workspace | null; compact: boolean }) => {
  const { t } = useTranslation('crossWorkspace');

  return (
    <>
      {current ? (
        <WorkspaceBadge name={current.name} size="sm" />
      ) : (
        <IconBuilding className="size-4" />
      )}{' '}
      {!compact && (
        <>
          <span className="hidden max-w-36 truncate text-sm font-medium sm:inline md:max-w-44">
            {current ? current.name : t('workspaces', 'Workspaces')}
          </span>
          <IconSelector className="hidden size-3.5 text-muted-foreground sm:block" />
        </>
      )}
    </>
  );
};

/**
 * The organisation picker beside the erxes mark: this tab's organisation, its role and settings,
 * and a search over the others, each with its own settings. Picking one opens it in this tab;
 * Plan & billing stays on Plan & billing. On Profile, outside every organisation, it lists them
 * all, the last one used marked, and is `active` on the page that manages them.
 */
export const WorkspaceSwitcher = ({
  compact = false,
  active = false,
}: {
  compact?: boolean;
  active?: boolean;
}) => {
  const { t } = useTranslation('crossWorkspace');
  const state = useWorkspaces();
  const side = useCoreTabSide();
  const [open, setOpen] = useState(false);

  if (!state?.enabled) return null;

  const { current } = state;
  const leave = () => setOpen(false);

  const label = current
    ? t('trigger', '{{initials}} {{name}}, {{role}}. Switch workspace', {
        ...current,
        initials: workspaceInitials(current.name),
      })
    : t('personal-trigger', 'Workspaces. Switch workspace');

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <CoreTabTooltip label={t('switch', 'Switch workspace')}>
        <Popover.Trigger
          render={
            <CapsuleSegment
              width={compact ? 'icon' : 'label'}
              aria-label={label}
              aria-current={active ? 'page' : undefined}
            />
          }
        >
          <TriggerFace current={current} compact={compact} />
        </Popover.Trigger>
      </CoreTabTooltip>
      <Popover.Content
        aria-label={t('switch', 'Switch workspace')}
        align="start"
        side={side}
        sideOffset={8}
        variant="flush"
        className="w-84 overflow-hidden"
      >
        <Suspense fallback={<Spinner size="sm" className="mx-auto my-6" />}>
          {open && <WorkspaceSwitcherPanel state={state} onLeave={leave} />}
        </Suspense>
      </Popover.Content>
    </Popover>
  );
};
