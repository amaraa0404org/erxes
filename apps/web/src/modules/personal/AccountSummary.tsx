import type { PersonalIdentity } from '@erxes/core-contract';
import {
  IconAdjustments,
  IconArrowUpRight,
  IconBuilding,
  IconChevronRight,
  IconCpu,
  IconSettings,
  IconShieldCheck,
  IconShieldLock,
  IconWorld,
} from '@tabler/icons-react';
import { Badge, badgeVariants, Button, buttonVariants, cn, IconTip, LANGUAGES } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { zoneLabel } from '~/lib/timeZones';
import { WorkspaceBadge } from '~/modules/workspaces/WorkspaceBadge';
import { workspaceAddress } from '~/modules/workspaces/workspaces';
import { AvatarUploader } from './AvatarUploader';
import { PersonalAvatar } from './chat/PersonalMessages';
import { ProfileAvatar } from './ProfileAvatar';
import { PROFILE_SURFACE, ProfileCard } from './ProfileSection';

/** Hero identity overview: avatar, name, sign-in email, and interactive status pills across erxes. */
export const IdentityHero = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');
  const shown = person.fullName || person.email;
  const zone = person.timezone ? zoneLabel(person.timezone) : null;

  return (
    <section
      className={cn(
        PROFILE_SURFACE,
        'relative overflow-hidden bg-linear-to-br from-primary/8 via-background to-background p-5 sm:p-6 dark:from-primary/14 dark:via-sidebar/70 dark:to-sidebar/70',
      )}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <ProfileAvatar
          fullName={person.fullName}
          email={person.email}
          avatarUrl={person.avatarUrl}
          size="xl"
        />
        <div className="min-w-0 flex-1 space-y-2.5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-0.5">
              <h2 className="truncate text-lg font-semibold tracking-tight sm:text-xl">{shown}</h2>
              <p className="truncate text-sm text-muted-foreground">{person.email}</p>
            </div>
            <AvatarUploader avatarUrl={person.avatarUrl} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={person.independent ? 'default' : 'secondary'}>
              {person.independent ? t('signInIndependent') : t('signInWorkspace')}
            </Badge>
            <Link
              to={paths.personal.security}
              className={cn(
                badgeVariants({ variant: person.twoFactor ? 'success' : 'secondary' }),
                'hover:opacity-85',
              )}
            >
              <IconShieldCheck />
              {person.twoFactor ? t('twoFactorOn') : t('twoFactorOff')}
            </Link>
            <Link
              to={paths.personal.integrations}
              className={cn(
                badgeVariants({ variant: person.assistantModel ? 'info' : 'muted' }),
                'max-w-52 hover:opacity-85',
              )}
            >
              <IconCpu />
              <span className="truncate">{person.assistantModel ?? t('noModelChip')}</span>
            </Link>
            {zone && (
              <Badge variant="muted">
                <IconWorld />
                {zone}
              </Badge>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};

/** The workspaces the person belongs to: clickable cards to jump straight in, plus quick settings. */
export const WorkspacesSummary = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');
  const { organizations } = person;

  return (
    <ProfileCard
      title={t('spaces')}
      description={t('spacesCount', { count: organizations.length })}
      icon={IconBuilding}
      actions={
        <Button
          variant="outline"
          size="sm"
          nativeButton={false}
          render={<Link to={paths.personal.workspaces} />}
        >
          {t('manage')}
          <IconChevronRight />
        </Button>
      }
    >
      {organizations.length > 0 ? (
        <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {organizations.map(({ orgId, name, role }) => {
            const settingsLabel = t('configure', { name });

            return (
              <li
                key={orgId}
                className="group flex items-center gap-2 rounded-lg border border-border/75 bg-muted/20 p-2.5 transition-colors hover:border-border hover:bg-muted/45"
              >
                <a
                  href={workspaceAddress(orgId)}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-md outline-none focus-visible:shadow-focus"
                >
                  <WorkspaceBadge name={name} size="lg" />
                  <span className="grid min-w-0 flex-1 gap-0.5 leading-tight">
                    <span className="flex items-center gap-1 text-sm font-medium group-hover:text-primary-text">
                      <span className="truncate">{name}</span>
                      <IconArrowUpRight
                        aria-hidden
                        className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100"
                      />
                    </span>
                    <span className="text-xs text-muted-foreground capitalize">{role}</span>
                  </span>
                </a>
                <IconTip label={settingsLabel}>
                  <a
                    href={workspaceAddress(orgId, paths.settings.general)}
                    aria-label={settingsLabel}
                    className={buttonVariants({ size: 'icon', variant: 'ghost', tone: 'muted' })}
                  >
                    <IconSettings />
                  </a>
                </IconTip>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <IconBuilding className="size-4" />
          {t('emptyHelp')}
        </p>
      )}
    </ProfileCard>
  );
};

/** Compact shortcuts to security, preferences and the personal assistant using already-loaded profile data. */
export const AccountSnapshot = ({ person }: { person: PersonalIdentity }) => {
  const { t, i18n } = useTranslation('personal');

  const activeLang =
    LANGUAGES.find(({ code }) => code === (person.language ?? i18n.language))?.label ??
    i18n.language;

  const layoutLabel = t(person.appearance.layout);

  const tiles = [
    {
      to: paths.personal.security,
      title: t('security'),
      detail: person.twoFactor ? t('twoFactorOn') : t('twoFactorOff'),
      icon: (
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-muted/60 text-muted-foreground">
          <IconShieldLock className="size-4" />
        </span>
      ),
    },
    {
      to: paths.personal.preferences,
      title: t('preferences'),
      detail: `${activeLang} · ${layoutLabel}`,
      icon: (
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-muted/60 text-muted-foreground">
          <IconAdjustments className="size-4" />
        </span>
      ),
    },
    {
      to: paths.personal.assistant,
      title: t('assistant'),
      detail: person.assistantModel ?? t('noModelChip'),
      icon: (
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-muted/60">
          <PersonalAvatar person={person} size={22} />
        </span>
      ),
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {tiles.map(({ to, title, detail, icon }) => (
        <Link
          key={to}
          to={to}
          className={cn(
            PROFILE_SURFACE,
            'group flex items-center gap-3 p-4 transition-colors outline-none hover:border-primary/35 hover:bg-accent/35 focus-visible:shadow-focus',
          )}
        >
          {icon}
          <span className="grid min-w-0 flex-1 gap-0.5 leading-tight">
            <span className="truncate text-sm font-medium group-hover:text-primary-text">
              {title}
            </span>
            <span className="truncate text-xs text-muted-foreground">{detail}</span>
          </span>
          <IconChevronRight
            aria-hidden
            className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
          />
        </Link>
      ))}
    </div>
  );
};
