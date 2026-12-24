import { type SubmitEvent, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { orpc } from '@erxes/core-contract/client';
import { useMutation } from '@tanstack/react-query';
import { isStrongPassword, usePasswordRule } from './passwordRule';
import { ResendCode } from './ResendCode';
import type { SignInSteps } from './signInFlow';
import {
  AuthField,
  AuthForm,
  AuthHeading,
  ErrorLine,
  SubmitButton,
  TextButton,
} from './components/AuthParts';

const CodeHeading = ({ email, newPassword }: { email: string; newPassword: boolean }) => {
  const { t } = useTranslation('common', { keyPrefix: 'auth' });

  return (
    <AuthHeading
      title={
        newPassword
          ? t('reset-title', 'Choose a new password')
          : t('code-title', 'Check your email')
      }
      subtitle={
        <Trans
          t={t}
          i18nKey="code-subtitle"
          defaults="We sent a 6-digit code to <b>{{email}}</b>. It works for 10 minutes."
          values={{ email }}
          components={{ b: <strong className="font-medium text-foreground" /> }}
        />
      }
    />
  );
};

/** The code, the password beside it, and the call that checks them. */
const useCodeForm = (
  steps: SignInSteps,
  { email, proof, newPassword }: { email: string; proof?: string; newPassword: boolean },
) => {
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const weak = newPassword && !isStrongPassword(password);

  const verify = useMutation(
    orpc.personal.verify.mutationOptions({
      onSuccess: (answer) => steps.follow(answer, email),
      onError: () => setCode(''),
    }),
  );

  const send = (digits: string) =>
    verify.mutate({ email, code: digits, proof, newPassword: newPassword ? password : undefined });

  return {
    code,
    password,
    setPassword,
    verify,
    codeMissing: submitted && code.length !== 6,
    passwordWeak: submitted && weak,
    typeCode: (value: string) => {
      const digits = value.replace(/\D/g, '').slice(0, 6);

      setCode(digits);

      if (digits.length === 6 && !newPassword && !verify.isPending) send(digits);
    },
    submit: (event: SubmitEvent) => {
      event.preventDefault();
      setSubmitted(true);

      if (code.length === 6 && !weak) send(code);
    },
  };
};

/**
 * The 6 digits emailed to the person. Alone they are sent as soon as the last one is typed; with
 * `newPassword` they come with the password that replaces a forgotten one.
 */
export const CodeStep = ({
  steps,
  email,
  proof,
  newPassword = false,
  onBack,
}: {
  steps: SignInSteps;
  email: string;
  proof?: string;
  newPassword?: boolean;
  onBack: () => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'auth' });
  const rule = usePasswordRule();
  const form = useCodeForm(steps, { email, proof, newPassword });

  return (
    <>
      <CodeHeading email={email} newPassword={newPassword} />
      <AuthForm onSubmit={form.submit} className="grid gap-5">
        <AuthField
          label={t('code', 'Code from the email')}
          value={form.code}
          onChange={form.typeCode}
          code="digits"
          autoComplete="one-time-code"
          error={form.codeMissing && t('code-required', 'Enter the 6 digits')}
        />
        {newPassword && (
          <AuthField
            label={t('new-password', 'New password')}
            type="password"
            autoComplete="new-password"
            value={form.password}
            onChange={form.setPassword}
            hint={rule}
            error={form.passwordWeak && rule}
          />
        )}
        <ErrorLine error={form.verify.error} />
        <SubmitButton pending={form.verify.isPending || form.verify.isSuccess}>
          {newPassword ? t('reset-save', 'Save and sign in') : t('continue', 'Continue')}
        </SubmitButton>
      </AuthForm>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <TextButton onClick={onBack}>{t('back', 'Back')}</TextButton>
        <ResendCode email={email} />
      </div>
    </>
  );
};
