import type { PersonalIdentity } from '@erxes/core-contract';
import { IconArrowUpRight } from '@tabler/icons-react';
import { cn } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { useRoleWord } from '~/modules/settings/roles/useRoles';
import { WorkspaceBadge } from '~/modules/workspaces/WorkspaceBadge';
import { workspaceHref } from '~/modules/workspaces/workspaces';
import { AvatarUploader } from './AvatarUploader';
import { PROFILE_SURFACE, ProfileRow } from './ProfileSection';

/** Who the page is about: their photo, name, username and the email they sign in with. */
export const IdentityHero = ({ person }: { person: PersonalIdentity }) => (
  <div className="flex items-center gap-5 sm:gap-6">
    <AvatarUploader person={person} />
    <div className="min-w-0 flex-1">
      <h1 className="truncate text-2xl font-semibold tracking-tight sm:text-3xl">
        {person.fullName || person.email}
      </h1>
      {person.username && <p className="truncate text-sm sm:text-base">@{person.username}</p>}
      <p className="truncate text-sm text-muted-foreground">{person.email}</p>
    </div>
  </div>
);

/** The workspaces the person works in, each a way in. */
export const WorkspacesSummary = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');
  const roleWord = useRoleWord();

  if (!person.organizations.length) return null;

  return (
    <ProfileRow
      title={t('spaces')}
      action={
        <Link
          to={paths.personal.workspaces}
          className="text-sm text-primary-text outline-none hover:underline focus-visible:underline"
        >
          {t('manage')}
        </Link>
      }
    >
      <ul className="grid gap-2.5 sm:grid-cols-2">
        {person.organizations.map((workspace) => (
          <li key={workspace.orgId}>
            <a
              href={workspaceHref(workspace)}
              className={cn(
                PROFILE_SURFACE,
                'group flex items-center gap-3 p-3 transition-colors outline-none hover:border-primary/40 focus-visible:shadow-focus',
              )}
            >
              <WorkspaceBadge name={workspace.name} logoUrl={workspace.logoUrl} size="xl" />
              <span className="grid min-w-0 flex-1 leading-tight">
                <span className="truncate text-sm font-medium">{workspace.name}</span>
                <span className="text-xs text-muted-foreground">{roleWord(workspace.role)}</span>
              </span>
              <IconArrowUpRight
                aria-hidden
                className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-primary-text"
              />
            </a>
          </li>
        ))}
      </ul>
    </ProfileRow>
  );
};
