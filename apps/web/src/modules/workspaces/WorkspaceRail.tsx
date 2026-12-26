import { IconPlus } from '@tabler/icons-react';
import { cn, Tooltip } from 'erxes-ui';
import { type ReactNode, Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { lazyNamed } from '~/lib/lazyNamed';
import { CoreTabSideContext } from '~/modules/navigation/coreTabSide';
import { CoreTabTooltip } from '~/modules/navigation/CoreTabTooltip';
import { useWorkspaceUnreadCounts } from '~/modules/notifications/workspaceNotifications';
import { useWorkspaceTargets } from './useWorkspaceTargets';
import { WorkspaceBadge } from './WorkspaceBadge';
import { switchTarget, useWorkspaces, type Workspace, workspaceHref } from './workspaces';

const AddWorkspaceDialog = lazyNamed(() => import('./AddWorkspaceDialog'), 'AddWorkspaceDialog');

/** One workspace: its square, marked when the page is in it, dotted when something is unread. */
const RailTile = ({
  workspace,
  current,
  unread,
  path,
}: {
  workspace: Workspace;
  current: boolean;
  unread: number;
  path: string;
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const { name, logoUrl, role } = workspace;

  const label = unread
    ? t('tile-unread', { name, role, count: unread })
    : t('tile', { name, role });

  return (
    <li className="group/tile relative flex w-full justify-center">
      <span
        aria-hidden
        className={cn(
          'absolute top-1/2 left-0 w-1 -translate-y-1/2 rounded-r-full bg-primary transition-all group-data-[framed=true]/layout:bg-current',
          current ? 'h-6' : 'h-0 group-hover/tile:h-3',
        )}
      />
      <CoreTabTooltip label={label}>
        <a
          href={workspaceHref(workspace, path)}
          aria-label={label}
          aria-current={current ? 'true' : undefined}
          className={cn(
            'relative rounded-lg outline-offset-2 transition focus-visible:outline-2 focus-visible:outline-ring/70 focus-visible:outline-solid',
            current ? 'opacity-100' : 'opacity-75 hover:opacity-100',
          )}
        >
          <WorkspaceBadge name={name} logoUrl={logoUrl} size="rail" />
          {unread > 0 && !current && (
            <span
              aria-hidden
              className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full border-2 border-sidebar bg-destructive"
            />
          )}
        </a>
      </CoreTabTooltip>
    </li>
  );
};

const AddTile = () => {
  const { t } = useTranslation('workspace', { keyPrefix: 'add' });
  const [open, setOpen] = useState(false);

  return (
    <>
      <CoreTabTooltip label={t('title')}>
        <button
          type="button"
          aria-label={t('title')}
          onClick={() => setOpen(true)}
          className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-dashed border-foreground/25 text-muted-foreground transition outline-offset-2 hover:border-foreground/50 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring/70 focus-visible:outline-solid group-data-[framed=true]/layout:text-current"
        >
          <IconPlus className="size-4" />
        </button>
      </CoreTabTooltip>
      <Suspense fallback={null}>
        {open && <AddWorkspaceDialog open onOpenChange={setOpen} />}
      </Suspense>
    </>
  );
};

/**
 * The person's workspaces down the window's left edge, there on every page: one click changes
 * workspace, "+" adds one, and `account` (the person) sits at the foot. Beside it is the
 * workspace itself, or their profile.
 */
export const WorkspaceRail = ({ account }: { account: ReactNode }) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const { pathname } = useLocation();
  const state = useWorkspaces();
  const { byOrg } = useWorkspaceUnreadCounts(useWorkspaceTargets());

  return (
    <CoreTabSideContext.Provider value="right">
      <Tooltip.Provider delay={300}>
        <nav
          aria-label={t('yours')}
          className="relative flex w-14 shrink-0 flex-col items-center gap-2 border-r border-border/80 bg-sidebar py-2.5 group-data-[framed=true]/layout:border-r-0 group-data-[framed=true]/layout:bg-transparent dark:group-data-[framed=true]/layout:text-primary-foreground"
        >
          <div className="hide-scroll flex min-h-0 w-full flex-1 flex-col items-center gap-2 overflow-y-auto py-0.5">
            <ul className="flex w-full flex-col gap-2">
              {state?.organizations.map((workspace) => (
                <RailTile
                  key={workspace.orgId}
                  workspace={workspace}
                  current={workspace.orgId === state.current?.orgId}
                  unread={byOrg[workspace.orgId] ?? 0}
                  path={switchTarget(pathname)}
                />
              ))}
            </ul>
            <AddTile />
          </div>
          {account}
        </nav>
      </Tooltip.Provider>
    </CoreTabSideContext.Provider>
  );
};
