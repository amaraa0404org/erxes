import { IconBell, IconBellOff, IconRefresh } from '@tabler/icons-react';
import { Button, IconTip } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { paths } from '~/lib/paths';
import {
  desktopSupported,
  useBrowserPermission,
} from '~/modules/notifications/useBrowserPermission';
import { useBrowserAlerts } from '~/modules/notifications/useNotificationSettings';

/** Browser permission requires a member gesture. A blocked site needs its settings instead. */
export const AssistantAlerts = () => {
  const { t } = useTranslation('assistant');
  const navigate = useNavigate();
  const { browser, save, saving, error, refetch } = useBrowserAlerts();
  const enable = t('enable-alerts', 'Turn on browser notifications');
  const { permission, setBrowser } = useBrowserPermission(save, enable);

  if (!desktopSupported() || (browser && permission === 'granted')) return null;

  if (browser === undefined && error) {
    const retry = t('retry-alerts', 'Could not load notification settings. Retry');

    return (
      <IconTip label={retry}>
        <Button
          variant="ghost"
          size="icon"
          tone="muted"
          aria-label={retry}
          onClick={() => void refetch()}
        >
          <IconRefresh />
        </Button>
      </IconTip>
    );
  }

  if (browser === undefined) return null;
  const blocked = permission === 'denied';

  const label = blocked
    ? t('blocked-alerts', 'Browser notifications are blocked. Open notification settings')
    : enable;

  return (
    <IconTip label={label}>
      <Button
        variant="ghost"
        size="icon"
        tone="muted"
        aria-label={label}
        disabled={saving}
        onClick={() => (blocked ? void navigate(paths.settings.notifications) : setBrowser(true))}
      >
        {blocked ? <IconBellOff /> : <IconBell />}
      </Button>
    </IconTip>
  );
};
