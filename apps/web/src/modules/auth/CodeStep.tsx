import { type SubmitEvent, useState } from 'react';
import { useAuthWords } from '~/modules/auth/useAuthWords';
import { messageOf, orpc } from '@erxes/core-contract/client';
import { useMutation } from '@tanstack/react-query';
import { Mailbox } from './Mailbox';
import { isStrongPassword, usePasswordRule } from './passwordRule';
import { ResendCode } from './ResendCode';
import type { SignInSteps } from './signInFlow';
import { AuthForm, AuthHeading, SubmitButton } from './components/AuthParts';
import { CodeField } from './components/CodeField';
import { NewPasswordField } from './NewPasswordField';

/** The code, the password beside it, and the call that checks them. */
const useCodeForm = (steps: SignInSteps, email: string, newPassword: boolean) => {
  const { t } = useAuthWords();
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [submitted, setSubmitted] = useState(false);
  // Counts the codes refused: a new form each time, empty and with the cursor in its first box.
  const [refused, setRefused] = useState(0);
  const weak = newPassword && !isStrongPassword(password);

  const verify = useMutation(
    orpc.personal.verify.mutationOptions({
      onSuccess: steps.follow,
      onError: () => {
        setCode('');
        setRefused((count) => count + 1);
      },
    }),
  );

  const send = (digits: string) =>
    verify.mutate({ email, code: digits, newPassword: newPassword ? password : undefined });

  const missing = submitted && code.length !== 6 && t('code-required', 'Enter the 6 digits');

  return {
    code,
    password,
    refused,
    setPassword,
    setCode,
    sending: verify.isPending || verify.isSuccess,
    codeError: code === '' && verify.error ? messageOf(verify.error) : missing,
    passwordWeak: submitted && weak,
    complete: (digits: string) => {
      if (!newPassword && !verify.isPending) send(digits);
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
  newPassword,
  onBack,
}: {
  steps: SignInSteps;
  email: string;
  newPassword: boolean;
  onBack: () => void;
}) => {
  const { t } = useAuthWords();
  const rule = usePasswordRule();
  const form = useCodeForm(steps, email, newPassword);

  return (
    <>
      <AuthHeading
        title={
          newPassword
            ? t('reset-title', 'Choose a new password')
            : t('code-title', 'Check your email')
        }
      />
      <Mailbox email={email} onChange={onBack} />
      <AuthForm key={form.refused} onSubmit={form.submit} className="grid gap-5">
        <CodeField
          label={t('code', 'Code from the email')}
          value={form.code}
          onChange={form.setCode}
          onComplete={form.complete}
          error={form.codeError}
        />
        {newPassword && (
          <NewPasswordField
            label={t('new-password', 'New password')}
            value={form.password}
            onChange={form.setPassword}
            error={form.passwordWeak && rule}
          />
        )}
        <SubmitButton pending={form.sending}>
          {newPassword ? t('reset-save', 'Save and sign in') : t('continue', 'Continue')}
        </SubmitButton>
      </AuthForm>
      <ResendCode send={() => orpc.personal.start.call({ email })} />
    </>
  );
};
