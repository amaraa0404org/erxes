import { orpc } from '@erxes/core-contract/client';
import { useMutation } from '@tanstack/react-query';
import { parseAsString, useQueryState } from 'nuqs';
import { useAuthWords } from '~/modules/auth/useAuthWords';
import { AuthShell, BackToSignIn } from './components/AuthParts';
import { NewPasswordForm, useEnterApp } from './NewPasswordForm';

/** The emailed reset link: choose a new password; signs in on this browser. */
export const ResetPasswordPage = () => {
  const { t } = useAuthWords();
  const [token] = useQueryState('token', parseAsString.withDefault(''));
  const enterApp = useEnterApp();
  const reset = useMutation(orpc.auth.resetPassword.mutationOptions({ onSuccess: enterApp }));

  return (
    <AuthShell title={t('reset-title', 'Choose a new password')}>
      <NewPasswordForm
        submitLabel={t('reset-save', 'Save and sign in')}
        pending={reset.isPending}
        error={reset.error}
        onSubmit={({ password }) => reset.mutate({ token, password })}
      />
      <BackToSignIn />
    </AuthShell>
  );
};
