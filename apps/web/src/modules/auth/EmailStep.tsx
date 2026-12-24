import { orpc } from '@erxes/core-contract/client';
import { useMutation } from '@tanstack/react-query';
import { type SubmitEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AuthField, AuthForm, ErrorLine, SubmitButton } from './components/AuthParts';
import { isEmail } from './emailAddress';
import { leaveToSignIn } from './signInFlow';

/** Emails a code to a person, who types it on the next step. */
export const useEmailCode = (onSent: (email: string) => void) =>
  useMutation(
    orpc.personal.start.mutationOptions({
      onSuccess: (answer, { email }) =>
        'redirect' in answer ? leaveToSignIn(answer.redirect) : onSent(email),
    }),
  );

/** The person's email; a code goes there. */
export const EmailStep = ({
  label,
  onSent,
}: {
  /** What the button says. */
  label: string;
  onSent: (email: string) => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'auth' });
  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const code = useEmailCode(onSent);

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    setSubmitted(true);

    if (isEmail(email)) code.mutate({ email: email.trim() });
  };

  return (
    <AuthForm onSubmit={submit} className="grid gap-5">
      <AuthField
        label={t('email')}
        type="email"
        autoComplete="username"
        placeholder={t('email-example', 'name@company.com')}
        value={email}
        onChange={setEmail}
        error={submitted && !isEmail(email) && t('email-invalid')}
      />
      <ErrorLine error={code.error} />
      <SubmitButton pending={code.isPending}>{label}</SubmitButton>
    </AuthForm>
  );
};
