import type { PersonalIdentity } from '@erxes/core-contract';
import {
  type Icon,
  IconAdjustments,
  IconBell,
  IconBrain,
  IconBuilding,
  IconPlug,
  IconShieldLock,
  IconSparkles,
  IconUserCircle,
} from '@tabler/icons-react';
import { cn, Sidebar } from 'erxes-ui';
import type { PropsWithChildren } from 'react';
import { useTranslation } from 'react-i18next';
import { serverPageIcon, serverPageTitle } from '~/modules/extensions/serverPages';
import { Link, useLocation } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { shownCount, useUnread } from '~/modules/notifications/useInbox';
import type { CameFrom } from './cameFrom';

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
  count?: string;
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
        {count !== undefined && (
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

/** Profile's sidebar: account, tools and workspaces. */
export const ProfileSidebar = ({ person }: { person: PersonalIdentity }) => {
  const { t, i18n } = useTranslation('personal');
  const { total: unread } = useUnread();

  const badgeFor = (to: string) => {
    if (to === p.workspaces) return String(person.organizations.length);

    if (to === p.notifications && unread) return shownCount(unread);

    return undefined;
  };

  return (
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
  );
};
