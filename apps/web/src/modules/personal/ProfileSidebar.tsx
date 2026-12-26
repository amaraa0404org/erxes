import type { PersonalIdentity } from '@erxes/core-contract';
import {
  type Icon,
  IconAdjustments,
  IconBell,
  IconBrain,
  IconBuilding,
  IconChevronLeft,
  IconPlug,
  IconShieldLock,
  IconSparkles,
  IconUserCircle,
} from '@tabler/icons-react';
import { cn, Sidebar } from 'erxes-ui';
import { useAtomValue } from 'jotai';
import type { PropsWithChildren } from 'react';
import { useTranslation } from 'react-i18next';
import { serverPageIcon, serverPageTitle } from '~/modules/extensions/serverPages';
import { Link, useLocation } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { useWorkspaceUnreadCounts } from '~/modules/notifications/workspaceNotifications';
import { useWorkspaceTargets } from '~/modules/workspaces/useWorkspaceTargets';
import { WorkspaceBadge } from '~/modules/workspaces/WorkspaceBadge';
import { lastWorkspaceState, workspaceAddress } from '~/modules/workspaces/workspaces';
import type { CameFrom } from './cameFrom';
import { PlainLink } from './personalLinks';
import { ProfileAvatar } from './ProfileAvatar';

const p = paths.personal;

/** Profile's pages, by group: `key` names the page in the `personal` words. */
const PROFILE_GROUPS: { group: string; pages: { to: string; key: string; icon: Icon }[] }[] = [
  {
    group: 'group-account',
    pages: [
      { to: p.root, key: 'profile', icon: IconUserCircle },
      { to: p.notifications, key: 'notifications', icon: IconBell },
      { to: p.security, key: 'security', icon: IconShieldLock },
      { to: p.preferences, key: 'preferences', icon: IconAdjustments },
    ],
  },
  {
    group: 'group-tools',
    pages: [
      { to: p.integrations, key: 'connections', icon: IconPlug },
      { to: p.assistant, key: 'assistant', icon: IconSparkles },
      { to: p.notes, key: 'memory', icon: IconBrain },
    ],
  },
  {
    group: 'group-workspaces',
    pages: [{ to: p.workspaces, key: 'spaces', icon: IconBuilding }],
  },
];

/** One navigation item in Profile's sidebar; optional `count` is decorative so the link keeps its exact name. */
const ProfileNavItem = ({
  to,
  name,
  icon: ItemIcon,
  count,
}: {
  to: string;
  name: string;
  icon: Icon;
  count?: number;
}) => {
  const { pathname, search } = useLocation();

  const active =
    to === p.root ? pathname === p.root : pathname === to || pathname.startsWith(`${to}/`);

  return (
    <Sidebar.MenuItem>
      <Sidebar.MenuButton
        isActive={active}
        aria-current={active ? 'page' : undefined}
        render={<Link to={to} state={{ from: `${pathname}${search}` } satisfies CameFrom} />}
      >
        <ItemIcon className={active ? 'text-primary-text' : 'text-accent-foreground'} />
        <span className="min-w-0 flex-1 truncate">{name}</span>
        {count !== undefined && count > 0 && (
          <span
            aria-hidden="true"
            className={cn(
              'shrink-0 rounded-full px-1.5 py-0.5 text-2xs leading-none font-medium tabular-nums',
              active ? 'bg-primary/15 text-primary-text' : 'bg-muted text-muted-foreground',
            )}
          >
            {count}
          </span>
        )}
      </Sidebar.MenuButton>
    </Sidebar.MenuItem>
  );
};

const NavGroup = ({ label, children }: PropsWithChildren<{ label: string }>) => (
  <Sidebar.Group variant="compact">
    <Sidebar.GroupLabel>{label}</Sidebar.GroupLabel>
    <Sidebar.GroupContent>
      <Sidebar.Menu>{children}</Sidebar.Menu>
    </Sidebar.GroupContent>
  </Sidebar.Group>
);

/** Back to the workspace used last, or the first one; none without a workspace. */
const BackToWorkspace = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('common', { keyPrefix: 'navigation' });
  const last = useAtomValue(lastWorkspaceState);

  const workspace =
    person.organizations.find(({ orgId }) => orgId === last) ?? person.organizations[0];

  if (!workspace) return null;

  return (
    <Sidebar.Header variant="sticky">
      <Sidebar.Menu>
        <Sidebar.MenuItem>
          <Sidebar.MenuButton render={<PlainLink to={workspaceAddress(workspace.orgId)} />}>
            <IconChevronLeft className="size-4 text-muted-foreground" />
            <WorkspaceBadge name={workspace.name} logoUrl={workspace.logoUrl} size="sm" />
            <span className="min-w-0 truncate">
              {t('back-to-app', 'Back to {{name}}', { name: workspace.name })}
            </span>
          </Sidebar.MenuButton>
        </Sidebar.MenuItem>
      </Sidebar.Menu>
      <SidebarIdentity person={person} />
    </Sidebar.Header>
  );
};

/** Compact identity badge grounding the sidebar in the signed-in person. */
const SidebarIdentity = ({ person }: { person: PersonalIdentity }) => {
  const shown = person.fullName || person.email;

  return (
    <div className="flex items-center gap-2.5 rounded-lg border border-border/70 bg-background/80 px-2.5 py-2 shadow-2xs dark:bg-background/50">
      <ProfileAvatar
        fullName={person.fullName}
        email={person.email}
        avatarUrl={person.avatarUrl}
        size="sm"
      />
      <div className="grid min-w-0 flex-1 gap-0.5 leading-tight">
        <span className="truncate text-sm font-semibold">{shown}</span>
        <span className="truncate text-xs text-muted-foreground">{person.email}</span>
      </div>
    </div>
  );
};

/** Profile's sidebar: back to a workspace, personal identity card, then account, tools and workspaces. */
export const ProfileSidebar = ({ person }: { person: PersonalIdentity }) => {
  const { t, i18n } = useTranslation('personal');
  const hasWorkspace = person.organizations.length > 0;
  const { total: unreadCount } = useWorkspaceUnreadCounts(useWorkspaceTargets());

  const badgeFor = (to: string) => {
    if (to === p.workspaces) return person.organizations.length;

    if (to === p.notifications) return unreadCount;

    return undefined;
  };

  return (
    <>
      {hasWorkspace ? (
        <BackToWorkspace person={person} />
      ) : (
        <Sidebar.Header variant="sticky">
          <SidebarIdentity person={person} />
        </Sidebar.Header>
      )}
      <Sidebar.Separator />
      <Sidebar.Content>
        {PROFILE_GROUPS.map(({ group, pages }) => (
          <NavGroup key={group} label={t(group)}>
            {pages.map(({ to, key, icon }) => (
              <ProfileNavItem key={to} to={to} name={t(key)} icon={icon} count={badgeFor(to)} />
            ))}
          </NavGroup>
        ))}
        {person.serverPages.length > 0 && (
          <NavGroup label={t('group-server')}>
            {person.serverPages.map((page) => (
              <ProfileNavItem
                key={`${page.extension}/${page.path}`}
                to={paths.serverPage(page.extension, page.path)}
                name={serverPageTitle(page, i18n.language)}
                icon={serverPageIcon}
              />
            ))}
          </NavGroup>
        )}
      </Sidebar.Content>
    </>
  );
};
