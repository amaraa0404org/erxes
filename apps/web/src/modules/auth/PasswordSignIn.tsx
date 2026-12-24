import { isApiError, orpc } from '@erxes/core-contract/client';
import { useMutation } from '@tanstack/react-query';
import { Button, Spinner } from 'erxes-ui';
import { type SubmitEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { AuthField, AuthForm, ErrorLine, SubmitButton } from './components/AuthParts';
import { useEmailCode } from './EmailStep';
import { isEmail } from './emailAddress';
import { useSignedIn } from './session';
import type { SignInSteps } from './signInFlow';

/** The code instead of a password, sent to the email already typed. */
const CodeInstead = ({
  email,
  steps,
  onMissing,
}: {
  email: string;
  steps: SignInSteps;
  onMissing: () => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'auth' });
  const code = useEmailCode(steps.toCode);

  return (
    <div className="grid gap-2">
      <Button
        type="button"
        variant="ghost"
        size="lg"
        className="w-full"
        disabled={code.isPending}
        onClick={() => (isEmail(email) ? code.mutate({ email: email.trim() }) : onMissing())}
      >
        {code.isPending && <Spinner size="sm" />}
        {t('code-instead', 'Email me a code instead')}
      </Button>
      <ErrorLine error={code.error} />
    </div>
  );
};

/**
 * Email and password. Where each organisation has its own members, an email several of them have
 * asks for the organisation's address too.
 */
export const PasswordSignIn = ({
  steps,
  emailCode,
}: {
  steps: SignInSteps;
  /** The server can also email a code. */
  emailCode: boolean;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'auth' });
  const signedIn = useSignedIn();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [subdomain, setSubdomain] = useState('');
  const [submitted, setSubmitted] = useState<'code' | 'password' | null>(null);

  const signIn = useMutation(
    orpc.auth.signIn.mutationOptions({
      onSuccess: (answer) =>
        'user' in answer ? signedIn(answer) : steps.follow(answer, email.trim()),
    }),
  );

  const needsOrganization = subdomain !== '' || isApiError(signIn.error, 'ORGANIZATION_REQUIRED');

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    setSubmitted('password');

    if (!isEmail(email) || !password) return;

    signIn.mutate({ email: email.trim(), password, subdomain: subdomain.trim() || undefined });
  };

  return (
    <div className="grid gap-3">
      <AuthForm onSubmit={submit} className="grid gap-5">
        <AuthField
          label={t('email')}
          type="email"
          autoComplete="username"
          placeholder={t('email-example', 'name@company.com')}
          value={email}
          onChange={setEmail}
          error={submitted !== null && !isEmail(email) && t('email-invalid')}
        />
        <AuthField
          label={t('password')}
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
          error={submitted === 'password' && !password && t('enter-your-password')}
          aside={
            <Link
              to={paths.forgotPassword}
              className="text-xs font-medium text-primary-text hover:underline"
            >
              {t('forgot-password')}
            </Link>
          }
        />
        {needsOrganization && (
          <AuthField
            label={t('organization-address', 'Workspace address')}
            autoComplete="organization"
            placeholder="acme"
            value={subdomain}
            onChange={setSubdomain}
          />
        )}
        <ErrorLine error={signIn.error} />
        <SubmitButton pending={signIn.isPending}>{t('sign-in')}</SubmitButton>
      </AuthForm>
      {emailCode && (
        <CodeInstead email={email} steps={steps} onMissing={() => setSubmitted('code')} />
      )}
    </div>
  );
};
