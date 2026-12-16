import {
  IconBellCog,
  IconLayoutDashboard,
  IconLock,
  IconMoodSmile,
  IconUserCircle,
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import { useCan } from '~/modules/auth/session';

/** Settings that belong to the signed-in member, not the organisation. */
export const useSettingsAccountPaths = () => {
  const { t } = useTranslation('common', { keyPrefix: 'sidebar' });
  const can = useCan();

  return [
    { name: t('profile', 'Profile'), to: paths.settings.profile, icon: IconUserCircle },
    { name: t('security', 'Password & security'), to: paths.settings.security, icon: IconLock },
    {
      name: t('notifications', 'Notifications'),
      to: paths.settings.notifications,
      icon: IconBellCog,
    },
    {
      name: t('appearance', 'Appearance'),
      to: paths.settings.appearance,
      icon: IconLayoutDashboard,
    },
    ...(can('assistant.chat')
      ? [
          {
            name: t('assistant-look', 'Assistant look'),
            to: paths.settings.assistantLook,
            icon: IconMoodSmile,
          },
        ]
      : []),
  ];
};
