import { NotificationDelivery } from '@erxes/core-contract';
import { IconLock } from '@tabler/icons-react';
import { Select } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

/** What each of core's notification groups covers, in a line. */
export const NOTIFICATION_GROUP_HINTS: Record<string, string> = {
  assigned: 'A customer or company is given to you',
  records:
    'Someone changes, merges or deletes a customer or company you own, or a plugin adds to its timeline',
  mentions: 'Someone mentions you in a note',
  replies: 'Assistant finishes a reply while you are away from the conversation',
  automations: 'Messages from automations, and automations you turned on that fail',
  transfer: 'Your imports finish and your exports are ready',
  security: 'Your role or password changes, new sign-ins, and security alerts for owners',
};

/** One notification category row with its delivery selector (or locked "Always on" indicator). */
export const NotificationDeliveryRow = ({
  title,
  hint,
  delivery,
  locked,
  emailOn,
  disabled,
  onChange,
}: {
  title: string;
  hint: string;
  delivery: NotificationDelivery;
  locked: boolean;
  emailOn: boolean;
  disabled: boolean;
  onChange: (next: NotificationDelivery) => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications.settings' });
  const titleId = useId();

  return (
    <div className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-4">
      <span className="min-w-0 flex-1">
        <span id={titleId} className="block text-sm font-medium">
          {title}
        </span>
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </span>
      {locked ? (
        <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground sm:w-52 sm:justify-end">
          <IconLock aria-hidden className="size-3.5" />
          {t('always-on', 'Always on')}
        </span>
      ) : (
        <Select
          value={delivery}
          disabled={disabled}
          onValueChange={(value) => {
            const parsed = NotificationDelivery.safeParse(value);

            if (parsed.success) onChange(parsed.data);
          }}
        >
          <Select.Trigger aria-labelledby={titleId} className="h-8 w-52 shrink-0">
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
