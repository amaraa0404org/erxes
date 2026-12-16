import { paths } from '~/lib/paths';
import {
  CORE_NOTIFICATION_GROUPS,
  NotificationDelivery,
  type NotificationSettings,
} from '@erxes/core-contract';
import { IconBellCog, IconLock } from '@tabler/icons-react';
import { PageContainer, PageHeader, ScrollArea, Select, Spinner, AppBreadcrumb } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { messageOf } from '@erxes/core-contract/client';
import { NotificationChannels } from '~/modules/notifications/NotificationChannels';
import { useNotificationSettings } from '~/modules/notifications/useNotifications';

type Group = NotificationSettings['groups'][number];

/** What each of core's groups covers, in a line. */
const GROUP_HINTS: Record<string, string> = {
  assigned: 'A customer or company is given to you',
  records:
    'Someone changes, merges or deletes a customer or company you own, or a plugin adds to its timeline',
  mentions: 'Someone mentions you in a note',
  automations: 'Messages from automations, and automations you turned on that fail',
  transfer: 'Your imports finish and your exports are ready',
  security: 'Your role or password changes, new sign-ins, and security alerts for owners',
};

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
    : t(`hints.${group.key}`, GROUP_HINTS[group.key] ?? '');

  return (
    <div className="flex items-center gap-4 py-3">
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">
          {group.plugin ? group.label : t(`groups.${group.key}`, group.label)}
        </span>
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </span>
      {group.locked ? (
        <span className="flex w-52 items-center justify-end gap-1.5 text-xs text-muted-foreground">
          <IconLock className="size-3.5" />
          {t('always-on', 'Always on')}
        </span>
      ) : (
        <Select
          value={group.delivery}
          disabled={disabled}
          onValueChange={(value) => {
            const delivery = NotificationDelivery.options.find((option) => option === value);

            if (delivery) onChange(delivery);
          }}
        >
          <Select.Trigger className="h-8 w-52">
            <Select.Value />
          </Select.Trigger>
          <Select.Content>
            <Select.Item value="email">
              {emailOn
                ? t('delivery.email', 'In erxes and email')
                : t('delivery.email-off', 'In erxes (email is off)')}
            </Select.Item>
            <Select.Item value="inbox">{t('delivery.inbox', 'In erxes only')}</Select.Item>
            <Select.Item value="off">{t('delivery.off', 'Off')}</Select.Item>
          </Select.Content>
        </Select>
      )}
    </div>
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
