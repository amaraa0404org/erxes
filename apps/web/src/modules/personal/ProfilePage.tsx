import type { PersonalIdentity } from '@erxes/core-contract';
import {
  IconBuilding,
  IconChevronRight,
  IconLogout,
  IconPlug,
  IconShieldLock,
  IconSparkles,
  IconUserCircle,
  IconAdjustments,
  IconBrain,
} from '@tabler/icons-react';
import { Button, cn } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { NavLink, useLocation, Link } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { Logo } from '~/modules/auth/components/Logo';
import { useSignOut } from '~/modules/auth/session';
import { Account, Preferences, Security } from './Account';
import { Spaces } from './Spaces';
import { Connections, Instructions } from './Connections';
import { Chat } from './Chat';

const p = paths.personal;

const pages = [
  [p.root, 'profile', IconUserCircle, Account],
  [p.workspaces, 'spaces', IconBuilding, Spaces],
  [p.preferences, 'preferences', IconAdjustments, Preferences],
  [p.security, 'security', IconShieldLock, Security],
  [p.integrations, 'connections', IconPlug, Connections],
  [p.assistant, 'assistant', IconSparkles, Chat],
  [p.notes, 'memory', IconBrain, Instructions],
] as const;

export const ProfilePage = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');
  const { pathname } = useLocation();
  const logout = useSignOut();
  const [, section, , Page] = pages.find(([path]) => path === pathname) ?? pages[0];

  return (
    <div className="h-svh overflow-y-auto bg-background text-foreground">
      <header className="flex items-center justify-between gap-3 border-b px-4 py-3 sm:px-7">
        <Link to={p.root} className="flex items-center gap-3 text-sm font-medium">
          <Logo className="h-7 w-14 text-primary-text" aria-label="erxes" />
          <span className="border-l pl-3">{t('account')}</span>
        </Link>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => logout.mutate()}
          disabled={logout.isPending}
        >
          <IconLogout />
          {t('signOut')}
        </Button>
      </header>
      <div className="mx-auto grid max-w-6xl gap-6 p-4 sm:p-8 md:flex md:gap-12 md:pt-12">
        <aside className="min-w-0 md:w-56 md:shrink-0">
          <Link to={p.root} className="mb-5 flex min-w-0 items-center gap-3 px-1">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-lg font-semibold text-primary-foreground">
              {(person.fullName || person.email).slice(0, 1).toUpperCase()}
            </span>
            <span className="grid min-w-0">
              <span className="truncate text-sm font-semibold">
                {person.fullName || t('account')}
              </span>
              <span className="truncate text-xs text-muted-foreground">{person.email}</span>
            </span>
          </Link>
          <nav
            aria-label={t('account')}
            className="grid grid-cols-2 gap-1 pb-2 sm:grid-cols-3 md:grid-cols-1"
          >
            {pages.map(([to, key, Icon]) => (
              <NavLink
                key={to}
                to={to}
                end
                className={({ isActive }) =>
                  cn(
                    'flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-sm font-medium hover:bg-accent',
                    isActive ? 'bg-accent text-primary-text' : 'text-muted-foreground',
                    key === 'connections' && 'md:mt-4',
                  )
                }
              >
                <Icon className="size-4" />
                {t(key)}
              </NavLink>
            ))}
          </nav>
        </aside>
        <main className="mx-auto w-full min-w-0 max-w-3xl space-y-6 pb-12">
          <div className="space-y-1.5">
            <h1 className="text-2xl font-semibold tracking-tight">{t(section)}</h1>
            <p className="text-sm text-muted-foreground">{t(section + 'Help')}</p>
          </div>
          <Page person={person} />
          {section === 'profile' && (
            <Link
              to={p.workspaces}
              className="flex items-center gap-3 rounded-xl border p-5 text-sm font-medium hover:bg-accent"
            >
              <IconBuilding className="size-5 text-primary-text" />
              {t('spaces')}
              <span className="ml-auto text-muted-foreground">{person.organizations.length}</span>
              <IconChevronRight className="size-4" />
            </Link>
          )}
        </main>
      </div>
    </div>
  );
};
