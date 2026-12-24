import { orpc } from '@erxes/core-contract/client';
import { useMutation } from '@tanstack/react-query';
import { type SubmitEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { isStrongPassword, usePasswordRule } from './passwordRule';
import { AuthField, AuthForm, AuthHeading, ErrorLine, SubmitButton } from './components/AuthParts';
import { LegalLine } from './LegalLine';

/** The last step of signing up: the person's name, and a password if they want one. */
export const ProfileStep = ({
  ticket,
  email,
  fullName: given,
  onDone,
}: {
  ticket: string;
  email: string;
  fullName: string | null;
  onDone: () => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'auth' });
  const rule = usePasswordRule();
  const [fullName, setFullName] = useState(given ?? '');
  const [password, setPassword] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const register = useMutation(orpc.personal.register.mutationOptions({ onSuccess: onDone }));
  const weak = password !== '' && !isStrongPassword(password);

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    setSubmitted(true);

    if (!fullName.trim() || weak) return;

    register.mutate({ ticket, fullName: fullName.trim(), password: password || undefined });
  };

  return (
    <>
      <AuthHeading
        title={t('profile-title', 'What should we call you?')}
        subtitle={t('profile-subtitle', 'Creating an account for {{email}}.', { email })}
      />
      <AuthForm onSubmit={submit} className="grid gap-5">
        <AuthField
          label={t('full-name', 'Full name')}
          autoComplete="name"
          value={fullName}
          onChange={setFullName}
          error={submitted && !fullName.trim() && t('full-name-required', 'Enter your name')}
        />
        <AuthField
          label={t('password-optional', 'Password (optional)')}
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={setPassword}
          hint={t(
            'password-optional-hint',
            'Leave it empty to sign in with a code we email you each time.',
          )}
          error={weak && submitted && rule}
        />
        <ErrorLine error={register.error} />
        <SubmitButton pending={register.isPending || register.isSuccess}>
          {t('register', 'Create account')}
        </SubmitButton>
        <LegalLine />
      </AuthForm>
    </>
  );
};
