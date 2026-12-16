import type { PersonalIdentity } from '@erxes/core-contract';
import {
  type Icon,
  IconAdjustments,
  IconBrain,
  IconBuilding,
  IconChevronLeft,
  IconPlug,
  IconShieldLock,
  IconSparkles,
  IconUserCircle,
} from '@tabler/icons-react';
import { NavigationMenuLinkItem, Sidebar } from 'erxes-ui';
import { useAtomValue } from 'jotai';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { lastWorkspaceState, workspaceAddress } from '~/modules/workspaces/workspaces';
import { PlainLink } from './personalLinks';

const p = paths.personal;

/** Profile's pages, by group: `key` names the page in the `personal` words. */
const PROFILE_GROUPS: { group: string; pages: { to: string; key: string; icon: Icon }[] }[] = [
  {
    group: 'group-account',
    pages: [
      { to: p.root, key: 'profile', icon: IconUserCircle },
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

/** Profile itself: active on its own address only, since every page is under it. */
const ProfileItem = ({ name, icon: ItemIcon }: { name: string; icon: Icon }) => {
  const active = useLocation().pathname === p.root;

  return (
    <Sidebar.MenuItem>
      <Sidebar.MenuButton
        isActive={active}
        aria-current={active ? 'page' : undefined}
        render={<Link to={p.root} />}
      >
        <ItemIcon className={active ? 'text-primary-text' : 'text-accent-foreground'} />
        <span className="min-w-0 flex-1 truncate">{name}</span>
      </Sidebar.MenuButton>
    </Sidebar.MenuItem>
  );
};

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
            <IconChevronLeft />
            <span className="min-w-0 truncate">
              {t('back-to-app', 'Back to {{name}}', { name: workspace.name })}
            </span>
          </Sidebar.MenuButton>
        </Sidebar.MenuItem>
      </Sidebar.Menu>
    </Sidebar.Header>
  );
};

/** Profile's sidebar: back to a workspace, then the account, personal tools and workspaces. */
export const ProfileSidebar = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');

  return (
    <>
      <BackToWorkspace person={person} />
      <Sidebar.Content>
        {PROFILE_GROUPS.map(({ group, pages }) => (
          <Sidebar.Group key={group} variant="compact">
            <Sidebar.GroupLabel>{t(group)}</Sidebar.GroupLabel>
            <Sidebar.GroupContent>
              <Sidebar.Menu>
                {pages.map(({ to, key, icon }) =>
                  to === p.root ? (
                    <ProfileItem key={to} name={t(key)} icon={icon} />
                  ) : (
                    <NavigationMenuLinkItem key={to} to={to} name={t(key)} icon={icon} />
                  ),
                )}
              </Sidebar.Menu>
            </Sidebar.GroupContent>
          </Sidebar.Group>
        ))}
      </Sidebar.Content>
    </>
  );
};
