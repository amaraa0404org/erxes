import { orpc } from '@erxes/core-contract/client';
import { useMutation } from '@tanstack/react-query';
import { Button, buttonVariants, Spinner } from 'erxes-ui';
import { useQueryState } from 'nuqs';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import { ErrorLine } from '~/modules/auth/components/AuthParts';

/** Shown at the top of Integrations when returning from Google's consent screen or after cancellation. */
export const GoogleOAuthBanner = () => {
  const { t } = useTranslation('personal');
  const [state] = useQueryState('state');
  const [code] = useQueryState('code');
  const [error] = useQueryState('error');

  const finish = useMutation(
    orpc.personal.callback.mutationOptions({
      gcTime: 0,
      onSuccess: () => window.location.replace(paths.personal.integrations),
    }),
  );

  if (state && code) {
    return (
      <section className="space-y-3 rounded-xl border border-primary/25 bg-primary/5 p-4 text-sm shadow-xs dark:bg-primary/10">
        <p className="font-medium">{t('googleConfirm')}</p>
        <ErrorLine error={finish.error} />
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            disabled={finish.isPending}
            onClick={() => finish.mutate({ code, state })}
          >
            {finish.isPending && <Spinner size="sm" />}
            {t('connect')}
          </Button>
          <a
            href={paths.personal.integrations}
            className={buttonVariants({ variant: 'ghost', size: 'sm' })}
          >
            {t('cancel')}
          </a>
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <p
        role="alert"
        className="rounded-xl border border-destructive/25 bg-destructive/5 px-4 py-3 text-sm text-destructive-text"
      >
        {t('cancelled')}
      </p>
    );
  }

  return null;
};
