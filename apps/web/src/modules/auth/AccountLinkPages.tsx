import { useMutation } from '@tanstack/react-query';
import { type SubmitEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { parseAsString, useQueryState } from 'nuqs';
import { orpc } from '@erxes/core-contract/client';
import { NewPasswordForm, useEnterApp } from './NewPasswordForm';
import { isEmail } from './emailAddress';
import {
  AuthField,
  AuthForm,
  AuthShell,
  BackToSignIn,
  ErrorLine,
  SubmitButton,
} from './components/AuthParts';

/** "Forgot password?" where members have their own password: always says the same, whether or not the email has an account. */
export const ForgotPasswordPage = () => {
  const { t } = useTranslation('common', { keyPrefix: 'auth' });
  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const request = useMutation(orpc.auth.requestPasswordReset.mutationOptions());
  const invalid = !isEmail(email);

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
        <output className="block text-sm">
          {t(
            'forgot-sent',
            'If {{email}} has an account, a link is on its way. It works for 30 minutes.',
            { email },
          )}
        </output>
      ) : (
        <AuthForm onSubmit={submit} className="grid gap-5">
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
          <SubmitButton pending={request.isPending}>
            {t('forgot-send', 'Email me a link')}
          </SubmitButton>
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
  const reset = useMutation(orpc.auth.resetPassword.mutationOptions({ onSuccess: enterApp }));

  return (
    <AuthShell
      title={t('reset-title', 'Choose a new password')}
      subtitle={t('reset-subtitle', 'Other devices are signed out when you save it.')}
    >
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
