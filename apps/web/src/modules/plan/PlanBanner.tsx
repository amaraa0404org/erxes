import type { SubscriptionInfo } from '@erxes/core-contract';
import { useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { BANNER_LINK, PageBanner } from '~/components/PageBanner';
import { paths } from '~/lib/paths';
import { useMinuteClock } from '~/lib/useMinuteClock';
import { useBillingEnabled } from '~/modules/extensions/useExtensionSlots';
import { usePlan } from './usePlan';

const titles = (plugins: SubscriptionInfo['plugins']) =>
  plugins.map((plugin) => plugin.title).join(', ');

/** What needs the workspace's attention, the worst first, and where it is put right. */
const useNotice = (plan: SubscriptionInfo | undefined) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'plan' });
  const fmt = useFormat();
  const now = useMinuteClock();

  if (!plan) return null;

  if (plan.organizationStatus !== 'active') {
    return { severe: true, message: t('banner-closed'), to: 'billing' as const };
  }

  const readOnly = plan.plugins.filter((plugin) => plugin.access === 'read_only');
  const [first] = readOnly;

  if (first) {
    return {
      severe: true,
      message: t('banner-read-only', {
        plugins: titles(readOnly),
        date: fmt.date(first.readOnlyUntil ?? new Date(now).toISOString()),
      }),
      to: 'marketplace' as const,
    };
  }

  const retrying = plan.plugins.filter((plugin) => plugin.status === 'past_due');

  return retrying.length
    ? {
        severe: false,
        message: t('banner-past-due', { plugins: titles(retrying) }),
        to: 'billing' as const,
      }
    : null;
};

/**
 * One line above every page when the workspace is closed (red), a plugin is read-only after
 * leaving the plan (red) or a payment is being retried (amber). Nothing otherwise.
 */
export const PlanBanner = () => {
  const { t } = useTranslation('workspace', { keyPrefix: 'plan' });
  const billing = useBillingEnabled();
  const notice = useNotice(usePlan().data);

  if (!notice) return null;

  return (
    <PageBanner severe={notice.severe} message={notice.message}>
      {notice.to === 'marketplace' && (
        <Link to={paths.marketplace.root} className={BANNER_LINK}>
          {t('open-marketplace')}
        </Link>
      )}
      {notice.to === 'billing' && billing && (
        <Link to={paths.settings.billing} className={BANNER_LINK}>
          {t('open-billing')}
        </Link>
      )}
    </PageBanner>
  );
};
