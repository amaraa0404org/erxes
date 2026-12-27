import { IconLock } from '@tabler/icons-react';
import { buttonVariants, Empty } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { useBillingEnabled } from '~/modules/extensions/useExtensionSlots';
import { usePlan } from './usePlan';

/** In place of every page of a closed workspace, with the reason for its owners and admins. */
export const ClosedWorkspace = () => {
  const { t } = useTranslation('workspace', { keyPrefix: 'closed' });
  const billing = useBillingEnabled();
  const reason = usePlan().data?.closedReason;

  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <Empty>
        <Empty.Header>
          <Empty.Media variant="icon">
            <IconLock />
          </Empty.Media>
          <Empty.Title>{t('title')}</Empty.Title>
          {reason && (
            <Empty.Description className="whitespace-pre-line">{reason}</Empty.Description>
          )}
        </Empty.Header>
        {billing && (
          <Empty.Content>
            <Link to={paths.settings.billing} className={buttonVariants()}>
              {t('open-billing')}
            </Link>
          </Empty.Content>
        )}
      </Empty>
    </div>
  );
};
