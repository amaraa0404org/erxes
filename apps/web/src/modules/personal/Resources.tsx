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

/** Inline button inside the Google Sheets provider row to start OAuth sign-in. */
export const GoogleConnectButton = () => {
  const { t } = useTranslation('personal');

  const start = useMutation(
    orpc.personal.authorize.mutationOptions({
      onSuccess: ({ url }) => window.location.assign(url),
    }),
  );

  return (
    <div className="flex flex-col items-end gap-1.5">
      <Button variant="outline" size="sm" disabled={start.isPending} onClick={() => start.mutate()}>
        {start.isPending && <Spinner size="sm" />}
        {t('google')}
      </Button>
      <ErrorLine error={start.error} />
    </div>
  );
};

export const Resources = ({ id }: { id: string }) => {
  const { t } = useTranslation('personal');
  const inspect = useMutation(orpc.personal.inspect.mutationOptions({ gcTime: 0 }));

  return (
    <div className="space-y-2 text-sm">
      <Button
        size="sm"
        variant="outline"
        disabled={inspect.isPending}
        onClick={() => (inspect.data ? inspect.reset() : inspect.mutate({ id }))}
      >
        {inspect.data ? t('hide') : t('inspect')}
      </Button>
      <ErrorLine error={inspect.error} />
      {inspect.data && (
        <ul className="max-h-56 divide-y divide-border/60 overflow-y-auto rounded-lg border border-border/70 bg-background/70 px-3 py-1">
          {inspect.data.length ? (
            inspect.data.map((name) => (
              <li className="truncate py-1.5 text-xs" key={name}>
                {name}
              </li>
            ))
          ) : (
            <li className="py-1.5 text-xs text-muted-foreground">{t('none')}</li>
          )}
        </ul>
      )}
    </div>
  );
};
