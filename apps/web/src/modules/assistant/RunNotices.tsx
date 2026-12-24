import { IconAlertTriangle, IconCoins } from '@tabler/icons-react';
import { Alert, Button, buttonVariants, cn } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { useBillingEnabled } from '~/modules/extensions/useExtensionSlots';

const BUY = cn(buttonVariants({ size: 'sm' }), 'mt-1 self-start');

export const ChatFailure = ({
  message,
  action,
}: {
  message: string;
  action?: { label: string; onClick: () => void };
}) => {
  const { t } = useTranslation('assistant');

  return (
    <Alert variant="destructive">
      <IconAlertTriangle />
      <Alert.Title>{t('failed', 'The reply stopped')}</Alert.Title>
      <Alert.Description>
        <p>{message}</p>
        {action && (
          <Button className="mt-1 self-start" size="sm" onClick={action.onClick}>
            {action.label}
          </Button>
        )}
      </Alert.Description>
    </Alert>
  );
};

export const OutOfCredits = ({ buyUrl }: { buyUrl: string | null }) => {
  const { t } = useTranslation('assistant');
  const billing = useBillingEnabled();

  return (
    <Alert variant="warning">
      <IconCoins />
      <Alert.Title>{t('credits.out', 'Out of AI credits')}</Alert.Title>
      {buyUrl ? (
        <Alert.Description>
          <a href={buyUrl} target="_blank" rel="noreferrer" className={BUY}>
            {t('credits.buy', 'Buy credits')}
          </a>
        </Alert.Description>
      ) : (
        billing && (
          <Alert.Description>
            <Link to={paths.settings.billing} className={BUY}>
              {t('credits.buy', 'Buy credits')}
            </Link>
          </Alert.Description>
        )
      )}
    </Alert>
  );
};
