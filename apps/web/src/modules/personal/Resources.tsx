import { orpc } from '@erxes/core-contract/client';
import { useMutation } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useQueryState } from 'nuqs';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import { ErrorLine } from '~/modules/auth/components/AuthParts';

export const GoogleConnect = () => {
  const { t } = useTranslation('personal');
  const [state] = useQueryState('state');
  const [code] = useQueryState('code');
  const [error] = useQueryState('error');

  const start = useMutation(
    orpc.personal.authorize.mutationOptions({
      onSuccess: ({ url }) => window.location.assign(url),
    }),
  );

  const finish = useMutation(
    orpc.personal.callback.mutationOptions({
      gcTime: 0,
      onSuccess: () => window.location.replace(paths.personal.integrations),
    }),
  );

  if (state && code)
    return (
      <section className="space-y-3 rounded-xl border p-4 text-sm">
        <p>{t('googleConfirm')}</p>
        <ErrorLine error={finish.error} />
        <div className="flex items-center gap-3">
          <Button disabled={finish.isPending} onClick={() => finish.mutate({ code, state })}>
            {t('connect')}
          </Button>
          <a href={paths.personal.integrations}>{t('cancel')}</a>
        </div>
      </section>
    );

  return (
    <div className="space-y-3">
      <ErrorLine error={start.error} />
      {error && <p role="alert">{t('cancelled')}</p>}
      <Button variant="outline" size="sm" disabled={start.isPending} onClick={() => start.mutate()}>
        {t('google')}
      </Button>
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
        <ul className="max-h-56 overflow-y-auto rounded-lg bg-muted p-3">
          {inspect.data.length ? (
            inspect.data.map((name) => (
              <li className="truncate py-1" key={name}>
                {name}
              </li>
            ))
          ) : (
            <li>{t('none')}</li>
          )}
        </ul>
      )}
    </div>
  );
};
