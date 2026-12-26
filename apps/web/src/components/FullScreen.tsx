import { messageOf } from '@erxes/core-contract/client';
import { Button, Spinner } from 'erxes-ui';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

/** Before a page is known. */
export const FullScreenSpinner = () => (
  <div className="flex h-svh items-center justify-center">
    <Spinner />
  </div>
);

/** What went wrong in place of the page, and a way to ask again. */
export const FullScreenError = ({ error, onRetry }: { error: Error; onRetry: () => void }) => {
  const { t } = useTranslation('common');

  return (
    <div role="alert" className="flex h-svh flex-col items-center justify-center gap-3 text-sm">
      <p className="text-destructive-text">{messageOf(error)}</p>
      <Button variant="outline" onClick={onRetry}>
        {t('try-again', 'Try again')}
      </Button>
    </div>
  );
};

/** Loads `href` in place of this page, outside the router. */
export const LoadPage = ({ href }: { href: string }) => {
  useEffect(() => window.location.replace(href), [href]);

  return <FullScreenSpinner />;
};
