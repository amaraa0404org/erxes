import type { PersonalActivity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import {
  IconCircleCheck,
  IconCircleX,
  IconHistory,
  IconShieldLock,
  IconUserCheck,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Badge, RelativeDateDisplay } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { QueryState } from '~/components/QueryState';
import { deviceOf } from '~/lib/device';
import { ProfileCard } from './ProfileSection';

const EventIcon = ({ action }: { action: PersonalActivity['action'] }) => {
  if (action === 'account.signed_in') {
    return <IconCircleCheck aria-hidden className="size-4 shrink-0 text-success-text" />;
  }

  if (action === 'account.sign_in_failed') {
    return <IconCircleX aria-hidden className="size-4 shrink-0 text-destructive-text" />;
  }

  if (
    action === 'account.password_changed' ||
    action === 'account.method_connected' ||
    action === 'account.method_removed' ||
    action === 'account.two_factor_enabled' ||
    action === 'account.two_factor_disabled' ||
    action === 'account.sessions_ended'
  ) {
    return <IconShieldLock aria-hidden className="size-4 shrink-0 text-primary-text" />;
  }

  return <IconUserCheck aria-hidden className="size-4 shrink-0 text-muted-foreground" />;
};

const ACTIVITY_KEY: Record<PersonalActivity['action'], string> = {
  'account.created': 'activityCreated',
  'account.updated': 'activityUpdated',
  'account.signed_in': 'activitySignedIn',
  'account.sign_in_failed': 'activitySignInFailed',
  'account.password_changed': 'activityPasswordChanged',
  'account.method_connected': 'activityMethodConnected',
  'account.method_removed': 'activityMethodRemoved',
  'account.two_factor_enabled': 'activityTwoFactorEnabled',
  'account.two_factor_disabled': 'activityTwoFactorDisabled',
  'account.sessions_ended': 'activitySessionsEnded',
};

const ActivityRow = ({ entry }: { entry: PersonalActivity }) => {
  const { t } = useTranslation('personal');
  const device = entry.userAgent ? deviceOf(entry.userAgent) : null;
  const detail = [device, entry.ip].filter(Boolean).join(' · ');

  return (
    <li className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
      <EventIcon action={entry.action} />
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{t(ACTIVITY_KEY[entry.action])}</span>
          {entry.action === 'account.sign_in_failed' && (
            <Badge variant="destructive" size="sm">
              {t('failedBadge')}
            </Badge>
          )}
          {entry.method && (
            <Badge variant="muted" size="sm">
              {entry.method}
            </Badge>
          )}
        </div>
        {detail && <p className="truncate text-xs text-muted-foreground">{detail}</p>}
      </div>
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
        <RelativeDateDisplay value={entry.createdAt} render={<span />}>
          <RelativeDateDisplay.Value value={entry.createdAt} />
        </RelativeDateDisplay>
      </span>
    </li>
  );
};

/** Recent sign-ins and security changes on the person's account. */
export const AccountActivityCard = () => {
  const { t } = useTranslation('personal');
  const activity = useQuery(orpc.personal.activity.queryOptions());

  return (
    <ProfileCard
      icon={IconHistory}
      title={t('recentActivity')}
      description={t('recentActivityHelp')}
    >
      <QueryState
        query={activity}
        className="py-4"
        isEmpty={(items) => items.length === 0}
        empty={<p className="text-sm text-muted-foreground">{t('noActivity')}</p>}
      >
        {(items) => (
          <ul className="divide-y divide-border/70 border-t border-border/70 pt-1">
            {items.map((entry) => (
              <ActivityRow key={entry.id} entry={entry} />
            ))}
          </ul>
        )}
      </QueryState>
    </ProfileCard>
  );
};
