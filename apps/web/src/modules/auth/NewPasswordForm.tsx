import { LANDING } from '~/lib/landing';
import { paths } from '~/lib/paths';
import type { Session } from '@erxes/core-contract';
import { type SubmitEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useSignedIn } from './session';
import { isStrongPassword, usePasswordRule } from './passwordRule';
import { AuthField, AuthForm, ErrorLine, SubmitButton } from './components/AuthParts';

interface NewPasswordValues {
  password: string;
  firstName?: string;
  lastName?: string;
}

const NameFields = ({
  firstName,
  lastName,
  onFirstName,
  onLastName,
}: {
  firstName: string;
  lastName: string;
  onFirstName: (value: string) => void;
  onLastName: (value: string) => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'auth' });

  return (
    <div className="grid grid-cols-2 gap-3">
      <AuthField
        label={t('first-name', 'First name')}
        autoComplete="given-name"
        value={firstName}
        onChange={onFirstName}
      />
      <AuthField
        label={t('last-name', 'Last name')}
        autoComplete="family-name"
        value={lastName}
        onChange={onLastName}
      />
    </div>
  );
};

/** A new password, typed twice and checked against the rule; with `withName`, the name too. */
export const NewPasswordForm = ({
  submitLabel,
  withName,
  pending,
  error,
  onSubmit,
}: {
  submitLabel: string;
  withName?: boolean;
  pending: boolean;
  error: Error | null;
  onSubmit: (values: NewPasswordValues) => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'auth' });
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  // Problems show once the button was pressed; before that the rule is a hint.
  const [submitted, setSubmitted] = useState(false);
  const weak = !isStrongPassword(password);
  const mismatch = repeat !== password;

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    setSubmitted(true);

    if (weak || mismatch) return;

    onSubmit({
      password,
      firstName: firstName.trim() || undefined,
      lastName: lastName.trim() || undefined,
    });
  };

  const rule = usePasswordRule();

  return (
    <AuthForm onSubmit={submit} className="grid gap-5">
      {withName && (
        <NameFields
          firstName={firstName}
          lastName={lastName}
          onFirstName={setFirstName}
          onLastName={setLastName}
        />
      )}
      <AuthField
        label={t('new-password', 'New password')}
        type="password"
        autoComplete="new-password"
        value={password}
        onChange={setPassword}
        hint={rule}
        error={submitted && weak && rule}
      />
      <AuthField
        label={t('repeat-password', 'Repeat it')}
        type="password"
        autoComplete="new-password"
        value={repeat}
        onChange={setRepeat}
        error={
          submitted && !weak && mismatch && t('password-mismatch', "The passwords don't match")
        }
      />
      <ErrorLine error={error} />
      <SubmitButton pending={pending}>{submitLabel}</SubmitButton>
    </AuthForm>
  );
};

/** Signs in with the session the link returned and opens the app. */
export const useEnterApp = () => {
  const signedIn = useSignedIn();
  const navigate = useNavigate();

  return (session: Session) => {
    signedIn(session);
    void navigate(paths.home, { replace: true, state: LANDING });
  };
};
