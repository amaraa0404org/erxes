import { paths } from '~/lib/paths';
import { useMutation } from '@tanstack/react-query';
import { Button, Spinner } from 'erxes-ui';
import { type SubmitEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { parseAsString, useQueryState } from 'nuqs';
import { orpc } from '@erxes/core-contract/client';
import { NewPasswordForm, useEnterApp } from './NewPasswordForm';
import { TwoFactorStep } from './TwoFactorStep';
import { AuthField, AuthForm, AuthShell, BackToSignIn, ErrorLine } from './components/AuthParts';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** "Forgot password?": always says the same, whether or not the email has an account. */
export const ForgotPasswordPage = () => {
  const { t } = useTranslation('common', { keyPrefix: 'auth' });
  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const request = useMutation(orpc.auth.requestPasswordReset.mutationOptions());
  const invalid = !EMAIL.test(email.trim());

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    setSubmitted(true);

    if (!invalid) request.mutate({ email: email.trim() });
  };

  return (
    <AuthShell
      title={t('forgot-title', 'Reset your password')}
      subtitle={t('forgot-subtitle', "We'll email you a link to choose a new one.")}
    >
      {request.isSuccess ? (
        <output className="block text-center text-sm">
          {t(
            'forgot-sent',
            'If {{email}} has an account, a link is on its way. It works for 30 minutes.',
            { email },
          )}
        </output>
      ) : (
        <AuthForm onSubmit={submit} className="grid w-full gap-4">
          <AuthField
            label={t('email', 'Email')}
            type="email"
            autoComplete="username"
            value={email}
            onChange={setEmail}
            error={
              submitted && invalid && t('email-invalid', 'Enter your email, like name@example.com')
            }
          />
          <ErrorLine error={request.error} />
          <Button type="submit" className="h-8" disabled={request.isPending}>
            {request.isPending && <Spinner size="sm" />}
            {t('forgot-send', 'Email me a link')}
          </Button>
        </AuthForm>
      )}
      <BackToSignIn />
    </AuthShell>
  );
};

/** The emailed reset link: choose a new password; signs in on this browser. */
export const ResetPasswordPage = () => {
  const { t } = useTranslation('common', { keyPrefix: 'auth' });
  const [token] = useQueryState('token', parseAsString.withDefault(''));
  const enterApp = useEnterApp();
  const [account] = useQueryState('account');
  const [challenge, setChallenge] = useState('');

  const personal = useMutation(
    orpc.personal.reset.mutationOptions({
      onSuccess: (result) =>
        'challenge' in result
          ? setChallenge(result.challenge)
          : window.location.assign(paths.personal.root),
    }),
  );

  const reset = useMutation(orpc.auth.resetPassword.mutationOptions({ onSuccess: enterApp }));

  if (challenge)
    return (
      <AuthShell title={t('verify')}>
        <TwoFactorStep challenge={challenge} onBack={() => window.location.assign(paths.home)} />
      </AuthShell>
    );

  return (
    <AuthShell
      title={t('reset-title', 'Choose a new password')}
      subtitle={t('reset-subtitle', 'Other devices are signed out when you save it.')}
    >
      <NewPasswordForm
        submitLabel={t('reset-save', 'Save and sign in')}
        pending={reset.isPending || personal.isPending}
        error={reset.error ?? personal.error}
        onSubmit={({ password }) =>
          account === '1' ? personal.mutate({ token, password }) : reset.mutate({ token, password })
        }
      />
      <BackToSignIn />
    </AuthShell>
  );
};
