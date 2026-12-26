import { orpc } from '@erxes/core-contract/client';
import { useMutation } from '@tanstack/react-query';
import { type ReactNode, type SubmitEvent, useState } from 'react';
import { useAuthWords } from '~/modules/auth/useAuthWords';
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
  given = '',
  onSent,
  children,
}: {
  /** What the button says. */
  label: string;
  /** The address already typed on another form. */
  given?: string;
  onSent: (email: string) => void;
  /** Another way in, under the button, with the address typed so far. */
  children?: (email: string) => ReactNode;
}) => {
  const { t } = useAuthWords();
  const [email, setEmail] = useState(given);
  const [submitted, setSubmitted] = useState(false);
  const code = useEmailCode(onSent);

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    setSubmitted(true);

    if (isEmail(email)) code.mutate({ email: email.trim() });
  };

  return (
    <div className="grid gap-3">
      <AuthForm onSubmit={submit} className="grid gap-5">
        <AuthField
          label={t('email')}
          type="email"
          autoComplete="username webauthn"
          placeholder={t('email-example', 'name@company.com')}
          value={email}
          onChange={setEmail}
          error={submitted && !isEmail(email) && t('email-invalid')}
        />
        <ErrorLine error={code.error} />
        <SubmitButton pending={code.isPending}>{label}</SubmitButton>
      </AuthForm>
      {children?.(email)}
    </div>
  );
};
