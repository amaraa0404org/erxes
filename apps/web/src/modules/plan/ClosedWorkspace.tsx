import { IconLock } from '@tabler/icons-react';
import { buttonVariants, Empty } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { useBillingEnabled } from '~/modules/extensions/useExtensionSlots';

/** In place of every page of a closed workspace: nothing is lost, and who can open it again. */
export const ClosedWorkspace = () => {
  const { t } = useTranslation('workspace', { keyPrefix: 'closed' });
  const billing = useBillingEnabled();

  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <Empty>
        <Empty.Header>
          <Empty.Media variant="icon">
            <IconLock />
          </Empty.Media>
          <Empty.Title>{t('title')}</Empty.Title>
          <Empty.Description>{billing ? t('help-billing') : t('help')}</Empty.Description>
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
