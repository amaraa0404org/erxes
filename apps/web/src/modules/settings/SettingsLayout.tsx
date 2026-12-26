import { AppLayout } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { PageOutlet } from '~/components/CrashBoundary';
import { useOpenSettingsPage } from './components/settingsMenu';
import { SettingsSidebar } from './components/SettingsSidebar';

/** Organization settings (the gear in the top bar), with the settings sidebar and title. */
export const SettingsLayout = () => {
  const { t } = useTranslation('common', { keyPrefix: 'navigation' });
  const open = useOpenSettingsPage();

  return (
    <AppLayout
      id="settings"
      title={t('organization-settings')}
      sidebar={<SettingsSidebar />}
      page={open?.key}
    >
      <PageOutlet />
    </AppLayout>
  );
};
