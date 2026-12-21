import { messageOf } from '@erxes/core-contract/client';
import { IconBrowser, IconMail } from '@tabler/icons-react';
import { cn, Switch, useToast } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { desktopSupported } from './useDesktopNotifications';

/** A change to the channels: the one switched. */
type ChannelChange = { email?: boolean; browser?: boolean };

const Channel = ({
  icon: Icon,
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  icon: typeof IconMail;
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) => {
  const id = useId();

  return (
    <label htmlFor={id} className="flex items-center gap-4 py-3">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-muted-foreground">{description}</span>
      </span>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </label>
  );
};

/**
 * The browser channel: its permission, the note under it, and the switch's handler. Turning it
 * on asks the browser first; it turns on once the browser allows it.
 */
const useBrowserChannel = (onChange: (change: ChannelChange) => void) => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications.settings' });
  const { toast } = useToast();

  const [permission, setPermission] = useState(() =>
    desktopSupported() ? Notification.permission : 'denied',
  );

  const askPermission = async () => {
    try {
      const answer = await Notification.requestPermission();

      setPermission(answer);

      if (answer === 'granted') onChange({ browser: true });
    } catch (failure) {
      toast({
        variant: 'destructive',
        title: t('browser', 'Browser'),
        description: messageOf(failure),
      });
    }
  };

  const toggleBrowser = (on: boolean) => {
    if (!on || !desktopSupported() || Notification.permission === 'granted') {
      onChange({ browser: on });

      return;
    }

    void askPermission();
  };

  const browserNote = !desktopSupported()
    ? t('browser-unsupported', "This browser can't show desktop notifications.")
    : permission === 'denied'
      ? t(
          'browser-denied',
          'Blocked in this browser: allow notifications for this site in its settings.',
        )
      : t(
          'browser-description',
          'Pop up new notifications while erxes is in the background (each browser asks once).',
        );

  return { permission, browserNote, toggleBrowser };
};

/** Email and browser, each on or off: a member's in one organisation, or the person's own. */
export const NotificationChannels = ({
  email,
  browser,
  pending,
  emailDescription,
  className,
  onChange,
}: {
  email: boolean;
  browser: boolean;
  pending: boolean;
  /** What email covers, where it differs from an organisation's groups. */
  emailDescription?: string;
  className?: string;
  onChange: (change: ChannelChange) => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications.settings' });
  const { permission, browserNote, toggleBrowser } = useBrowserChannel(onChange);

  return (
    <section className={cn('rounded-lg border bg-background px-5 py-2', className)}>
      <h2 className="pt-2 text-base font-semibold">{t('channels', 'How you’re notified')}</h2>
      <div className="divide-y">
        <Channel
          icon={IconMail}
          label={t('email', 'Email')}
          description={
            emailDescription ??
            t(
              'email-description',
              'For the groups below set to “In erxes and email”. Security alerts are always emailed.',
            )
          }
          checked={email}
          disabled={pending}
          onChange={(on) => onChange({ email: on })}
        />
        <Channel
          icon={IconBrowser}
          label={t('browser', 'Browser')}
          description={browserNote}
          checked={browser && permission === 'granted'}
          disabled={pending || !desktopSupported() || permission === 'denied'}
          onChange={toggleBrowser}
        />
      </div>
    </section>
  );
};
