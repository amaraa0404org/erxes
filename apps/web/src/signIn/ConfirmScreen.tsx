import { useQueryState } from 'nuqs';
import { FullScreenError, FullScreenSpinner, LoadPage } from '~/components/FullScreen';
import { nextPageQuery } from '~/lib/nextPage';
import { AuthShell } from '~/modules/auth/components/AuthParts';
import { isSignedOut, useSetupStatus } from '~/modules/auth/session';
import { useSecurityQuery } from '~/modules/security/confirmFirst';
import { ConfirmForm } from '~/modules/security/ConfirmForm';
import { useSecurityWords } from '~/modules/security/useSecurityWords';
import { HOME } from './request';

/** The site somebody goes on to wants proof that it is them, though they are signed in here. */
export const ConfirmScreen = () => {
  const { t } = useSecurityWords();
  const [next] = useQueryState('next', nextPageQuery.next);
  const security = useSecurityQuery('personal');
  const setup = useSetupStatus(true);
  const onwards = next ?? HOME;

  if (security.isPending || setup.isPending) return <FullScreenSpinner />;

  // Signed out meanwhile: the way on asks them to sign in.
  if (isSignedOut(security.error)) return <LoadPage href={onwards} />;

  if (security.isError)
    return <FullScreenError error={security.error} onRetry={() => void security.refetch()} />;

  return (
    <AuthShell title={t('confirm-title')}>
      <ConfirmForm
        owner="personal"
        security={security.data}
        onConfirmed={() => window.location.replace(onwards)}
      />
    </AuthShell>
  );
};
