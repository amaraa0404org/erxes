import type { PendingInvitation, PersonalNotification } from '@erxes/core-contract';
import { Button, toast } from 'erxes-ui';
import { useSetAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { bellOpenState } from './bellState';
import { useNotificationText } from './notificationText';
import type { Arrival } from './arrivals';
import { useOpenNotification } from './useOpenNotification';

/** A toast with one button, which closes it. */
const showToast = ({
  action,
  onAction,
  ...content
}: {
  variant: 'default' | 'warning';
  title: string;
  description?: string;
  action: string;
  onAction?: () => void;
}) => {
  const shown = toast({
    ...content,
    action: onAction && (
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          shown.dismiss();
          onAction();
        }}
      >
        {action}
      </Button>
    ),
  });
};

/**
 * What is worth a toast in the tab in front: an important notification (priority `high`: email
 * sending halted, its limit reached, …) from any workspace, with a button that opens it, and an
 * invitation, with one that opens the bell. Only the front tab toasts, so several open tabs show
 * it once; one in the background leaves it to the desktop popup and the count.
 */
export const useNotificationToasts = () => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications' });
  const text = useNotificationText();
  const open = useOpenNotification();
  const setBellOpen = useSetAtom(bellOpenState);

  const tellImportant = (notification: PersonalNotification, workspace?: string) => {
    const { title, body } = text(notification);

    showToast({
      variant: 'warning',
      title,
      description: [workspace, body].filter(Boolean).join(' · ') || undefined,
      action: t('open', 'Open'),
      onAction: notification.link ? () => open(notification) : undefined,
    });
  };

  const tellInvited = ({ organization, inviter, role }: PendingInvitation) =>
    showToast({
      variant: 'default',
      title: t('invited', { name: organization, defaultValue: 'Invitation to {{name}}' }),
      description: [inviter, role].filter(Boolean).join(' · '),
      action: t('show', 'Show'),
      onAction: () => setBellOpen(true),
    });

  return (arrival: Arrival) => {
    if (document.visibilityState !== 'visible') return;

    if ('invitation' in arrival) tellInvited(arrival.invitation);
    else if (arrival.notification.priority === 'high')
      tellImportant(arrival.notification, arrival.workspace?.name);
  };
};
