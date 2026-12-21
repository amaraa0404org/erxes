import { paths } from '~/lib/paths';
import {
  CORE_NOTIFICATION_GROUPS,
  type NotificationDelivery,
  type NotificationSettings,
} from '@erxes/core-contract';
import { IconBellCog } from '@tabler/icons-react';
import { PageContainer, PageHeader, ScrollArea, Spinner, AppBreadcrumb } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { messageOf } from '@erxes/core-contract/client';
import { NotificationChannels } from '~/modules/notifications/NotificationChannels';
import {
  NOTIFICATION_GROUP_HINTS,
  NotificationDeliveryRow,
} from '~/modules/notifications/NotificationDeliveryRow';
import { useNotificationSettings } from '~/modules/notifications/useNotifications';

type Group = NotificationSettings['groups'][number];

const GroupRow = ({
  group,
  emailOn,
  disabled,
  onChange,
}: {
  group: Group;
  emailOn: boolean;
  disabled: boolean;
  onChange: (delivery: NotificationDelivery) => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications.settings' });

  const hint = group.plugin
    ? t('plugin-hint', 'Everything {{name}} notifies you about', { name: group.label })
    : t(`hints.${group.key}`, NOTIFICATION_GROUP_HINTS[group.key] ?? '');

  return (
    <NotificationDeliveryRow
      title={group.plugin ? group.label : t(`groups.${group.key}`, group.label)}
      hint={hint}
      delivery={group.delivery}
      locked={group.locked}
      emailOn={emailOn}
      disabled={disabled}
      onChange={onChange}
    />
  );
};

type SettingsUpdate = ReturnType<typeof useNotificationSettings>['update'];

/** Core's groups in their fixed order, then the plugins'. */
const GroupSections = ({
  settings,
  update,
}: {
  settings: NotificationSettings;
  update: SettingsUpdate;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications.settings' });

  const core = CORE_NOTIFICATION_GROUPS.map((definition) =>
    settings.groups.find((group) => !group.plugin && group.key === definition.key),
  ).filter((group): group is Group => Boolean(group));

  const plugins = settings.groups.filter((group) => group.plugin);

  const row = (group: Group) => (
    <GroupRow
      key={group.key}
      group={group}
      emailOn={settings.email}
      disabled={update.isPending}
      onChange={(delivery) => update.mutate({ groups: { [group.key]: delivery } })}
    />
  );

  return (
    <>
      <section className="rounded-lg border bg-background px-5 py-2">
        <h2 className="pt-2 text-base font-semibold">{t('what', 'What you hear about')}</h2>
        <div className="divide-y">{core.map(row)}</div>
      </section>
      <section className="rounded-lg border bg-background px-5 py-2">
        <h2 className="pt-2 text-base font-semibold">{t('plugins', 'Plugins')}</h2>
        {plugins.length ? (
          <div className="divide-y">{plugins.map(row)}</div>
        ) : (
          <p className="py-3 text-sm text-muted-foreground">{t('no-plugins', 'No plugins yet.')}</p>
        )}
      </section>
    </>
  );
};

const SettingsBody = () => {
  const { settings, loading, error, update } = useNotificationSettings();

  if (error) {
    return <p className="py-12 text-center text-sm text-destructive-text">{messageOf(error)}</p>;
  }

  if (loading || !settings) return <Spinner area="lg" />;

  return (
    <>
      <NotificationChannels
        email={settings.email}
        browser={settings.browser}
        pending={update.isPending}
        onChange={(change) => update.mutate(change)}
      />
      <GroupSections settings={settings} update={update} />
    </>
  );
};

/**
 * Settings › Notifications: how you're told (email, browser) and, per group
 * of notifications (each plugin one group), whether in erxes and by email,
 * in erxes only, or not at all. Security is always on.
 */
export const NotificationSettingsPage = () => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications.settings' });

  return (
    <PageContainer>
      <PageHeader>
        <PageHeader.Start>
          <AppBreadcrumb
            items={[
              {
                label: t('title', 'Notifications'),
                to: paths.settings.notifications,
                icon: IconBellCog,
              },
            ]}
          />
        </PageHeader.Start>
      </PageHeader>
      <ScrollArea className="flex-1">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 p-6">
          <p className="text-sm text-muted-foreground">
            {t(
              'description',
              'Choose how and about what you hear. These settings are yours; teammates choose their own.',
            )}
          </p>
          <SettingsBody />
        </div>
      </ScrollArea>
    </PageContainer>
  );
};
