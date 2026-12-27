import { IconCheck, IconPlus } from '@tabler/icons-react';
import { Badge, DropdownMenu } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { shownCount } from '~/modules/notifications/useInbox';
import { useRoleWord } from '~/modules/settings/roles/useRoles';
import { WorkspaceBadge } from './WorkspaceBadge';
import { switchTarget, type Workspace, workspaceHref, type WorkspaceState } from './workspaces';

/** Keeps the open workspace in sight in a list long enough to scroll. */
const showRow = (row: HTMLElement | null) => row?.scrollIntoView({ block: 'nearest' });

const Row = ({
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
  const { name, logoUrl, signIn } = workspace;
  const role = useRoleWord()(workspace.role);

  return (
    <DropdownMenu.LinkItem
      ref={current ? showRow : undefined}
      href={workspaceHref(workspace, path)}
      label={name}
      aria-label={
        unread ? t('tile-unread', { name, role, count: unread }) : t('tile', { name, role })
      }
      aria-current={current ? 'true' : undefined}
    >
      <span className="flex min-w-0 flex-1 items-center gap-2.5 py-1.5">
        <WorkspaceBadge name={name} logoUrl={logoUrl} size="xl" />
        <span className="grid min-w-0 flex-1 leading-tight">
          <span className="truncate font-medium">{name}</span>
          <span className="truncate text-xs text-muted-foreground">
            {signIn ? `${role} · ${t('signs-in-with', { label: signIn.label })}` : role}
          </span>
        </span>
        {unread > 0 && <Badge size="sm">{shownCount(unread)}</Badge>}
        {current && <IconCheck className="size-4 shrink-0 text-primary-text" />}
      </span>
    </DropdownMenu.LinkItem>
  );
};

/**
 * The person's workspaces at the head of a menu: one click (or a letter and Enter) changes
 * workspace, the last row adds one. Past five they scroll, so what is under them stays put.
 */
export const WorkspaceSelector = ({
  state,
  unread,
  onAdd,
}: {
  state: WorkspaceState;
  /** Unread notifications by workspace. */
  unread: Record<string, number>;
  onAdd: () => void;
}) => {
  const { t } = useTranslation('workspace');
  const path = switchTarget(useLocation().pathname);

  return (
    <DropdownMenu.Group aria-label={t('workspaces.yours')}>
      <div className="styled-scroll max-h-60 overflow-y-auto">
        {state.organizations.map((workspace) => (
          <Row
            key={workspace.orgId}
            workspace={workspace}
            current={workspace.orgId === state.current?.orgId}
            unread={unread[workspace.orgId] ?? 0}
            path={path}
          />
        ))}
      </div>
      <DropdownMenu.Item onClick={onAdd}>
        <span className="flex min-w-0 flex-1 items-center gap-2.5 py-1.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md border border-dashed border-foreground/25 text-muted-foreground">
            <IconPlus className="size-4" />
          </span>
          <span className="truncate">{t('add.title')}</span>
        </span>
      </DropdownMenu.Item>
    </DropdownMenu.Group>
  );
};
