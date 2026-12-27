import { IconAlertTriangle, IconCoins } from '@tabler/icons-react';
import { Alert, Button, buttonVariants, cn } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { CreditsView } from '~/modules/extensions/CreditsView';
import { useBillingEnabled, useCreditsSlot } from '~/modules/extensions/useExtensionSlots';

const BUY = cn(buttonVariants({ size: 'sm' }), 'mt-1 self-start');

export const ChatFailure = ({
  message,
  action,
}: {
  message: string;
  action?: { label: string; onClick: () => void } | undefined;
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

const OutOfCreditsAlert = ({ children }: { children?: ReactNode }) => {
  const { t } = useTranslation('assistant');

  return (
    <Alert variant="warning">
      <IconCoins />
      <Alert.Title>{t('credits.out', 'Out of AI credits')}</Alert.Title>
      {children && <Alert.Description>{children}</Alert.Description>}
    </Alert>
  );
};

/** With a way to where the credits are bought, which may be another workspace's Billing. */
export const OutOfCredits = ({ buyUrl }: { buyUrl: string | null }) => {
  const { t } = useTranslation('assistant');
  const billing = useBillingEnabled();

  return (
    <OutOfCreditsAlert>
      {buyUrl ? (
        <a href={buyUrl} target="_blank" rel="noreferrer" className={BUY}>
          {t('credits.buy', 'Buy credits')}
        </a>
      ) : (
        billing && (
          <Link to={paths.settings.billing} className={BUY}>
            {t('credits.buy', 'Buy credits')}
          </Link>
        )
      )}
    </OutOfCreditsAlert>
  );
};

/** In a workspace's own chat, which that workspace pays for: bought here, where an extension sells them. */
export const WorkspaceOutOfCredits = ({ buyUrl }: { buyUrl: string | null }) =>
  useCreditsSlot() ? (
    <OutOfCreditsAlert>
      <CreditsView placement="out-of-credits" />
    </OutOfCreditsAlert>
  ) : (
    <OutOfCredits buyUrl={buyUrl} />
  );
