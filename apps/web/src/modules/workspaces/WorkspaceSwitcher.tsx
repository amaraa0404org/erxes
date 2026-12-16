import { paths } from '~/lib/paths';
import {
  IconBuilding,
  IconCheck,
  IconSelector,
  IconSettings,
  IconSettings2,
} from '@tabler/icons-react';
import { Badge, buttonVariants, cn, Command, IconTip, Popover } from 'erxes-ui';
import { useAtomValue } from 'jotai';
import { type ComponentProps, type MouseEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { CapsuleSegment } from '~/modules/navigation/CoreTabControls';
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

/** Whether `workspace`'s name or role holds the search `query`. */
const matches = (workspace: Workspace, query: string) => {
  const words = query.trim().toLocaleLowerCase();

  return [workspace.name, workspace.role].some((text) => text.toLocaleLowerCase().includes(words));
};

/** This tab's organisation, the person's role in it, and the way into its settings here. */
const CurrentWorkspace = ({
  workspace,
  onLeave,
}: {
  workspace: Workspace;
  onLeave: () => void;
}) => {
  const { t } = useTranslation('crossWorkspace');

  return (
    <div className="m-1.5 mb-0 flex items-center gap-3 rounded-lg border border-border/70 bg-muted/30 p-2.5">
      <WorkspaceBadge name={workspace.name} size="xl" />
      <div className="grid min-w-0 flex-1 gap-0.5">
        <span className="truncate text-sm font-semibold">{workspace.name}</span>
        <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          <span className="truncate">{workspace.role}</span>
          <Badge variant="success" size="sm">
            <IconCheck />
            {t('current', 'Current')}
          </Badge>
        </span>
      </div>
      <Link
        to={paths.settings.general}
        onClick={onLeave}
        className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'shrink-0 rounded-md')}
      >
        <IconSettings />
        {t('settings', 'Settings')}
      </Link>
    </div>
  );
};

/**
 * An option opening `path` in organisation `orgId`: Enter or a click opens it in this tab, a
 * modified click in a new one. The tooltip's trigger props land on the link.
 */
const WorkspaceItem = ({
  orgId,
  path,
  value,
  children,
  ...props
}: Omit<ComponentProps<'a'>, 'href'> & { orgId: string; path: string; value: string }) => (
  <Command.Item asChild value={value} inset="flush" onSelect={() => openWorkspace(orgId, path)}>
    <a {...props} href={workspaceAddress(orgId, path)} onClickCapture={keepNewTabClicks}>
      {children}
    </a>
  </Command.Item>
);

/**
 * One organisation to switch to, and beside it its settings. Both are options of the list, side
 * by side, so neither holds the other and the arrow keys reach each.
 */
const WorkspaceRow = ({
  workspace,
  target,
  lastUsed,
}: {
  workspace: Workspace;
  target: string;
  lastUsed: boolean;
}) => {
  const { t } = useTranslation('crossWorkspace');
  const settingsLabel = t('settings-for', 'Settings for {{name}}', { name: workspace.name });

  return (
    <div className="flex items-center gap-1">
      <WorkspaceItem
        orgId={workspace.orgId}
        path={target}
        value={workspace.orgId}
        className="flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-md px-2"
      >
        <WorkspaceBadge name={workspace.name} />
        <span className="min-w-0 flex-1 truncate">{workspace.name}</span>
        {lastUsed && (
          <Badge variant="secondary" size="sm">
            {t('last-used', 'Last used')}
          </Badge>
        )}
        <span className="shrink-0 text-xs text-muted-foreground">{workspace.role}</span>
      </WorkspaceItem>
      <IconTip label={settingsLabel}>
        <WorkspaceItem
          orgId={workspace.orgId}
          path={paths.settings.general}
          value={`${workspace.orgId}/settings`}
          aria-label={settingsLabel}
          className="flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
        >
          <IconSettings />
        </WorkspaceItem>
      </IconTip>
    </div>
  );
};

/**
 * A search over the other organisations, each opening in this tab. The list filters here, not
 * in cmdk, so each row's settings hide with its row.
 */
const OtherWorkspaces = ({ state }: { state: WorkspaceState }) => {
  const { t } = useTranslation('crossWorkspace');
  const { pathname } = useLocation();
  const last = useAtomValue(lastWorkspaceState);
  const [query, setQuery] = useState('');
  const others = state.organizations.filter(({ orgId }) => orgId !== state.current?.orgId);
  const shown = others.filter((workspace) => matches(workspace, query));
  const target = switchTarget(pathname);

  return (
    <Command shouldFilter={false}>
      <div className="pt-1">
        <Command.Input
          value={query}
          onValueChange={setQuery}
          placeholder={t('find', 'Find a workspace')}
          aria-label={t('find', 'Find a workspace')}
          variant="primary"
          focusOnMount
        />
      </div>
      <Command.List>
        <Command.Empty>
          <span className="block px-4 text-muted-foreground">
            {others.length
              ? t('no-match', 'No workspace matches. Ask an admin there to invite you.')
              : t('no-others', 'No other workspaces yet. Create or link one in Manage workspaces.')}
          </span>
        </Command.Empty>
        {shown.length > 0 && (
          <Command.Group
            heading={
              state.current ? t('switch-to', 'Switch to') : t('open-workspace', 'Open a workspace')
            }
          >
            <div className="flex flex-col gap-1">
              {shown.map((workspace) => (
                <WorkspaceRow
                  key={workspace.orgId}
                  workspace={workspace}
                  target={target}
                  lastUsed={!state.current && workspace.orgId === last}
                />
              ))}
            </div>
          </Command.Group>
        )}
      </Command.List>
    </Command>
  );
};

/** The way to the person's page that manages their workspaces, outside every organisation. */
const SwitcherFooter = ({ onLeave }: { onLeave: () => void }) => {
  const { t } = useTranslation('crossWorkspace');

  return (
    <div className="border-t p-1.5">
      <PersonalPageLink
        to={paths.personal.workspaces}
        onClick={onLeave}
        className={cn(
          buttonVariants({ variant: 'ghost', size: 'sm' }),
          'h-8 w-full justify-start rounded-md text-muted-foreground hover:text-foreground',
        )}
      >
        <IconSettings2 />
        {t('manage-workspaces', 'Manage workspaces')}
      </PersonalPageLink>
    </div>
  );
};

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
        {current && <CurrentWorkspace workspace={current} onLeave={leave} />}
        <OtherWorkspaces state={state} />
        <SwitcherFooter onLeave={leave} />
      </Popover.Content>
    </Popover>
  );
};
