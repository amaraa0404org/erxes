import {
  CORE_NOTIFICATION_GROUPS,
  type NotificationDelivery,
  type PersonalIdentity,
} from '@erxes/core-contract';
import { AppearanceLanding } from '@erxes/core-contract/authAppearance';
import {
  IconBellCog,
  IconBuilding,
  IconCompass,
  IconHistory,
  IconHome,
  IconUserCircle,
} from '@tabler/icons-react';
import { Select, ToggleGroup } from 'erxes-ui';
import { type ComponentType, type ReactNode, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { CORE_APPS, useCoreAppLabel } from '~/modules/navigation/apps';
import {
  NOTIFICATION_GROUP_HINTS,
  NotificationDeliveryRow,
} from '~/modules/notifications/NotificationDeliveryRow';
import type { AppearanceEditor } from '~/modules/settings/appearance/AppearanceChoices';
import { ProfileCard } from './ProfileSection';

const HOME = '/';

const StartChoiceLabel = ({
  icon: Icon,
  children,
}: {
  icon: ComponentType<{ className?: string }>;
  children: ReactNode;
}) => (
  <span className="flex items-center gap-2">
    <Icon className="size-4 text-muted-foreground" />
    {children}
  </span>
);

/** Startup destination after sign-in (`landing`) and default opening page inside a workspace (`startPage`). */
export const StartupCard = ({ editor }: { editor: AppearanceEditor }) => {
  const { t } = useTranslation('personal');
  const { t: appearanceT } = useTranslation('settings', { keyPrefix: 'appearance' });
  const coreLabel = useCoreAppLabel();
  const landingHeading = useId();
  const startPageHeading = useId();
  const pickedApp = CORE_APPS.find((app) => app.path === editor.appearance.startPage);

  return (
    <ProfileCard
      icon={IconCompass}
      title={t('startupSection')}
      description={t('startupSectionHelp')}
    >
      <div className="divide-y divide-border/70 border-t border-border/70 pt-4">
        <div className="flex flex-col gap-3 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1 space-y-0.5">
            <h3 id={landingHeading} className="text-sm font-medium">
              {t('landingLabel')}
            </h3>
            <p className="text-xs leading-relaxed text-muted-foreground">{t('landingHelp')}</p>
          </div>
          <ToggleGroup
            aria-labelledby={landingHeading}
            variant="chip"
            className="shrink-0 flex-wrap justify-start sm:justify-end"
            value={[editor.appearance.landing]}
            onValueChange={([next]) => {
              const parsed = AppearanceLanding.safeParse(next);

              if (parsed.success) editor.setAppearance({ landing: parsed.data });
            }}
          >
            <ToggleGroup.Item value="choose">
              <IconBuilding />
              {t('landingChoose')}
            </ToggleGroup.Item>
            <ToggleGroup.Item value="last">
              <IconHistory />
              {t('landingLast')}
            </ToggleGroup.Item>
            <ToggleGroup.Item value="profile">
              <IconUserCircle />
              {t('landingProfile')}
            </ToggleGroup.Item>
          </ToggleGroup>
        </div>
        <div className="flex flex-col gap-3 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1 space-y-0.5">
            <h3 id={startPageHeading} className="text-sm font-medium">
              {t('startPageLabel')}
            </h3>
            <p className="text-xs leading-relaxed text-muted-foreground">{t('startPageHelp')}</p>
          </div>
          <Select
            value={pickedApp?.path ?? HOME}
            onValueChange={(next) =>
              editor.setAppearance({ startPage: next === HOME ? null : next })
            }
          >
            <Select.Trigger aria-labelledby={startPageHeading} className="w-56">
              <Select.Value />
            </Select.Trigger>
            <Select.Content>
              <Select.Item value={HOME}>
                <StartChoiceLabel icon={IconHome}>
                  {appearanceT('start-home', 'Home')}
                </StartChoiceLabel>
              </Select.Item>
              {CORE_APPS.map((app) => (
                <Select.Item key={app.id} value={app.path}>
                  <StartChoiceLabel icon={app.icon}>{coreLabel(app)}</StartChoiceLabel>
                </Select.Item>
              ))}
            </Select.Content>
          </Select>
        </div>
      </div>
    </ProfileCard>
  );
};

/** Per-category notification matrix synced across all accessible workspaces. */
export const NotificationCategoriesCard = ({
  person,
  pending,
  onChange,
}: {
  person: PersonalIdentity;
  pending: boolean;
  onChange: (key: string, delivery: NotificationDelivery) => void;
}) => {
  const { t } = useTranslation('personal');
  const { t: settingsT } = useTranslation('common', { keyPrefix: 'notifications.settings' });

  return (
    <ProfileCard
      icon={IconBellCog}
      title={t('notificationCategories')}
      description={t('notificationCategoriesHelp')}
    >
      <div className="divide-y divide-border/70 border-t border-border/70 pt-1">
        {CORE_NOTIFICATION_GROUPS.map((group) => (
          <NotificationDeliveryRow
            key={group.key}
            title={settingsT(`groups.${group.key}`, group.label)}
            hint={settingsT(`hints.${group.key}`, NOTIFICATION_GROUP_HINTS[group.key] ?? '')}
            delivery={
              group.key === 'security'
                ? 'inbox'
                : (person.notificationGroups[group.key] ?? group.default)
            }
            locked={group.key === 'security'}
            emailOn={person.notifyByEmail}
            disabled={pending}
            onChange={(delivery) => onChange(group.key, delivery)}
          />
        ))}
      </div>
    </ProfileCard>
  );
};
