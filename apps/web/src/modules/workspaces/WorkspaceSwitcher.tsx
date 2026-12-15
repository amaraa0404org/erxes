import { IconCheck, IconChevronDown, IconLink, IconList } from '@tabler/icons-react';
import { Badge, Button, buttonVariants, Command, Popover } from 'erxes-ui';
import { type MouseEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { useCoreTabSide } from '~/modules/navigation/coreTabSide';
import { CoreTabTooltip } from '~/modules/navigation/CoreTabTooltip';
import { ManageWorkspacesDialog } from './ManageWorkspacesDialog';
import { WorkspaceBadge } from './WorkspaceBadge';
import {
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

const CurrentWorkspace = ({ workspace }: { workspace: Workspace }) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });

  return (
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
  );
};

const OtherWorkspaces = ({ state, target }: { state: WorkspaceState; target: string }) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const others = state.organizations.filter(({ orgId }) => orgId !== state.current?.orgId);

  return (
    <Command.Group heading={t('switch-to', 'Switch to')}>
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
            {workspace.orgId === state.homeOrgId && (
              <Badge variant="secondary" size="sm">
                {t('home', 'Home')}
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

/**
 * The organisation picker beside the erxes mark: this tab's organisation and role, and a search
 * over the others. Picking one opens it in this tab; Plan & billing stays on Plan & billing.
 * From the home organisation it also links and unlinks organisations.
 */
export const WorkspaceSwitcher = ({ compact = false }: { compact?: boolean }) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const state = useWorkspaces();
  const side = useCoreTabSide();
  const [open, setOpen] = useState(false);
  const [managing, setManaging] = useState(false);

  if (!state?.enabled || !state.current) return null;

  const { current } = state;
  const atHome = current.orgId === state.homeOrgId;

  const label = t('trigger', '{{initials}} {{name}}, {{role}}. Switch workspace', {
    ...current,
    initials: workspaceInitials(current.name),
  });

  return (
    <>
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
            <WorkspaceBadge name={current.name} />{' '}
            {!compact && (
              <>
                <span className="hidden max-w-40 truncate sm:inline">{current.name}</span>
                <IconChevronDown className="hidden size-3.5 text-muted-foreground sm:block" />
              </>
            )}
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
          <CurrentWorkspace workspace={current} />
          <WorkspaceSearch state={state} />
          <div className="flex items-center justify-between gap-2 border-t p-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setOpen(false);
                setManaging(true);
              }}
            >
              <IconLink />
              {t('manage', 'Link or unlink')}
            </Button>
            {/* The unscoped home asks which organisation, as after sign-in. */}
            <a href="/" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
              <IconList />
              {t('all', 'All workspaces')}
            </a>
          </div>
        </Popover.Content>
      </Popover>
      <ManageWorkspacesDialog
        open={managing}
        onOpenChange={setManaging}
        state={state}
        atHome={atHome}
      />
    </>
  );
};
