import { paths } from '~/lib/paths';
import {
  IconBuilding,
  IconCheck,
  IconChevronDown,
  IconSettings,
  IconSettings2,
  IconUserCircle,
} from '@tabler/icons-react';
import { Badge, Button, buttonVariants, Command, Popover } from 'erxes-ui';
import { useAtomValue } from 'jotai';
import { type MouseEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { useCoreTabSide } from '~/modules/navigation/coreTabSide';
import { CoreTabTooltip } from '~/modules/navigation/CoreTabTooltip';
import { PersonalPageLink } from '~/modules/personal/personalLinks';
import { WorkspaceBadge } from './WorkspaceBadge';
import {
  lastWorkspaceState,
  openWorkspace,
  switchTarget,
  useWorkspaces,
  type Workspace,
  type WorkspaceState,
  workspaceAddress,
  workspaceInitials,
} from './workspaces';

/** A modified click opens the link in a new tab, as the browser does; a plain one switches here. */
const keepNewTabClicks = (event: MouseEvent<HTMLAnchorElement>) => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) event.stopPropagation();
  else event.preventDefault();
};

/** This tab's organisation, its role, and the way into its settings in this tab. */
const CurrentWorkspace = ({
  workspace,
  onLeave,
}: {
  workspace: Workspace;
  onLeave: () => void;
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const { t: nav } = useTranslation('common', { keyPrefix: 'navigation' });

  return (
    <>
      <div className="flex items-center gap-3 border-b p-3">
        <WorkspaceBadge name={workspace.name} size="xl" />
        <div className="grid min-w-0 flex-1">
          <span className="truncate text-sm font-medium">{workspace.name}</span>
          <span className="truncate text-xs text-muted-foreground">
            {t('you-are', 'You are {{role}} here', { role: workspace.role })}
          </span>
        </div>
        <Badge variant="success" size="sm">
          <IconCheck />
          {t('current', 'Current')}
        </Badge>
      </div>
      <Link
        to={paths.settings.general}
        onClick={onLeave}
        className="flex items-center gap-2 px-4 py-2 text-sm hover:bg-accent"
      >
        <IconSettings className="size-4" />
        {nav('organization-settings', 'Organization settings')}
      </Link>
    </>
  );
};

const OtherWorkspaces = ({ state, target }: { state: WorkspaceState; target: string }) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const { t: tw } = useTranslation('crossWorkspace');
  const last = useAtomValue(lastWorkspaceState);
  const others = state.organizations.filter(({ orgId }) => orgId !== state.current?.orgId);

  return (
    <Command.Group
      heading={
        state.current ? t('switch-to', 'Switch to') : tw('open-workspace', 'Open a workspace')
      }
    >
      {others.map((workspace) => (
        <Command.Item
          asChild
          key={workspace.orgId}
          value={workspace.orgId}
          keywords={[workspace.name, workspace.role]}
          inset="flush"
          onSelect={() => openWorkspace(workspace.orgId, target)}
        >
          <a
            href={workspaceAddress(workspace.orgId, target)}
            onClickCapture={keepNewTabClicks}
            className="flex size-full items-center gap-2 px-2"
          >
            <WorkspaceBadge name={workspace.name} />
            <span className="min-w-0 flex-1 truncate">{workspace.name}</span>
            {!state.current && workspace.orgId === last && (
              <Badge variant="secondary" size="sm">
                {tw('last-used', 'Last used')}
              </Badge>
            )}
            <span className="text-xs text-muted-foreground">{workspace.role}</span>
          </a>
        </Command.Item>
      ))}
    </Command.Group>
  );
};

const WorkspaceSearch = ({ state }: { state: WorkspaceState }) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const { pathname } = useLocation();

  return (
    <Command>
      <Command.Input
        placeholder={t('find', 'Find a workspace')}
        aria-label={t('find', 'Find a workspace')}
        variant="secondary"
        focusOnMount
      />
      <Command.List className="max-h-72 overflow-y-auto">
        <Command.Empty>
          {t('no-match', 'No workspace matches. Ask an admin there to invite you.')}
        </Command.Empty>
        <OtherWorkspaces state={state} target={switchTarget(pathname)} />
      </Command.List>
    </Command>
  );
};

/** Manage workspaces and My profile: the person's own pages, outside every organisation. */
const SwitcherFooter = ({ onLeave }: { onLeave: () => void }) => {
  const { t } = useTranslation('crossWorkspace');
  const className = buttonVariants({ variant: 'ghost', size: 'sm' });

  return (
    <div className="flex items-center justify-between gap-2 border-t p-1">
      <PersonalPageLink to={paths.personal.workspaces} onClick={onLeave} className={className}>
        <IconSettings2 />
        {t('manage-workspaces', 'Manage workspaces')}
      </PersonalPageLink>
      <PersonalPageLink to={paths.personal.root} onClick={onLeave} className={className}>
        <IconUserCircle />
        {t('my-profile', 'My profile')}
      </PersonalPageLink>
    </div>
  );
};

/** What the trigger shows: this tab's organisation, or the person's own space on Profile. */
const TriggerFace = ({ current, compact }: { current: Workspace | null; compact: boolean }) => {
  const { t } = useTranslation('crossWorkspace');

  return (
    <>
      {current ? (
        <WorkspaceBadge name={current.name} />
      ) : (
        <IconBuilding className="size-4 text-muted-foreground" />
      )}{' '}
      {!compact && (
        <>
          <span className="hidden max-w-40 truncate sm:inline">
            {current ? current.name : t('workspaces', 'Workspaces')}
          </span>
          <IconChevronDown className="hidden size-3.5 text-muted-foreground sm:block" />
        </>
      )}
    </>
  );
};

/**
 * The organisation picker beside the erxes mark: this tab's organisation and role, and a search
 * over the others. Picking one opens it in this tab; Plan & billing stays on Plan & billing.
 * On Profile, outside every organisation, it lists them all, the last one used marked.
 */
export const WorkspaceSwitcher = ({ compact = false }: { compact?: boolean }) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const { t: tw } = useTranslation('crossWorkspace');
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
    : tw('personal-trigger', 'Workspaces. Switch workspace');

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <CoreTabTooltip label={t('switch', 'Switch workspace')}>
        <Popover.Trigger
          render={
            <Button
              type="button"
              variant="nav"
              size={compact ? 'icon' : 'default'}
              aria-label={label}
              className="min-w-0 shrink"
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
        className="w-80"
      >
        {current && <CurrentWorkspace workspace={current} onLeave={leave} />}
        <WorkspaceSearch state={state} />
        <SwitcherFooter onLeave={leave} />
      </Popover.Content>
    </Popover>
  );
};
