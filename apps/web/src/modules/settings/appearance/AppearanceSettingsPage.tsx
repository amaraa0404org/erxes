import { IconLayoutDashboard } from '@tabler/icons-react';
import { AppBreadcrumb, PageContainer, PageHeader, ScrollArea } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import { useAppearance } from '~/modules/appearance/useAppearance';
import { FrameSections, Section } from './AppearanceChoices';
import { StartPageChoice } from './StartPageChoice';

/** Settings > Appearance: where the app tabs sit and the frame around the app, per member. */
export const AppearanceSettingsPage = () => {
  const { t } = useTranslation('settings', { keyPrefix: 'appearance' });
  const { appearance, setAppearance } = useAppearance();

  return (
    <PageContainer>
      <PageHeader>
        <PageHeader.Start>
          <AppBreadcrumb
            items={[
              {
                label: t('title', 'Appearance'),
                to: paths.settings.appearance,
                icon: IconLayoutDashboard,
              },
            ]}
          />
        </PageHeader.Start>
      </PageHeader>
      <ScrollArea className="flex-1">
        <div className="mx-auto flex max-w-4xl flex-col gap-8 p-6">
          <Section
            title={t('start-page', 'Start page')}
            description={t('start-page-description', 'Where erxes opens.')}
          >
            {(labelledBy) => <StartPageChoice labelledBy={labelledBy} />}
          </Section>
          <FrameSections
            editor={{ appearance, setAppearance: (change) => setAppearance(change) }}
          />
        </div>
      </ScrollArea>
    </PageContainer>
  );
};
