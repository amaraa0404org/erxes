import { IconCreditCard, IconSparkles } from '@tabler/icons-react';
import { buttonVariants } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import { DetourLink } from '~/modules/navigation/returnTrip';
import { CreditsView } from '~/modules/extensions/CreditsView';
import { useBillingEnabled, useCreditsSlot } from '~/modules/extensions/useExtensionSlots';
import type { Integration } from './catalog';
import { IntegrationLayout, OverviewSection, useIntegrationTab } from './IntegrationLayout';

const Overview = ({ integration }: { integration: Integration }) => {
  const { t } = useTranslation('settings', { keyPrefix: 'integrations.erxes-ai' });
  const billing = useBillingEnabled();
  // It has its own way to Billing.
  const credits = useCreditsSlot();
  const active = integration.status.state === 'connected';

  return (
    <div className="space-y-6">
      <OverviewSection title={t('managed-title', 'Built into this workspace')}>
        <p className="rounded-lg border p-4 text-sm">
          {active
            ? t(
                'managed-active',
                'Erxes AI comes with this workspace. The assistant and AI employees run on it, with no API key to add.',
              )
            : t('managed-unavailable', 'Erxes AI is not available right now.')}
        </p>
      </OverviewSection>
      <CreditsView placement="settings-ai" />
      <div className="flex flex-wrap gap-2">
        <DetourLink
          to={paths.settings.assistantModel}
          back={integration.name}
          className={buttonVariants({ variant: 'outline' })}
        >
          <IconSparkles />
          {t('model-link', 'Assistant model')}
        </DetourLink>
        {billing && !credits && (
          <DetourLink
            to={paths.settings.billing}
            back={integration.name}
            className={buttonVariants({ variant: 'outline' })}
          >
            <IconCreditCard />
            {t('credits-link', 'Billing and credits')}
          </DetourLink>
        )}
      </div>
    </div>
  );
};

/** Erxes AI where the server holds its key: the page explains it instead of a Connect form. */
export const ErxesAiIntegration = ({ integration }: { integration: Integration }) => {
  const { t } = useTranslation('settings', { keyPrefix: 'integrations' });
  const [tab, setTab] = useIntegrationTab('overview');

  return (
    <IntegrationLayout
      integration={integration}
      tab={tab}
      onTab={setTab}
      tabs={[
        {
          value: 'overview',
          label: t('tab.overview', 'Overview'),
          content: <Overview integration={integration} />,
        },
      ]}
    />
  );
};
