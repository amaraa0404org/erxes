import { isApiError, orpc } from '@erxes/core-contract/client';
import { useMutation } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { type SubmitEvent, useState } from 'react';
import { useAuthWords } from '~/modules/auth/useAuthWords';
import { pageOrganization } from '~/modules/workspaces/workspaces';
import { AuthField, AuthForm, ErrorLine, SubmitButton, TextButton } from './components/AuthParts';
import { useEmailCode } from './EmailStep';
import { isEmail } from './emailAddress';
import { type SetupStatus, useSignedIn } from './session';
import { leaveToSignIn, type SignInSteps } from './signInFlow';
import { useCompanyOf } from './useCompanyOf';
import { useForgotPassword } from './useForgotPassword';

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
  const { t } = useAuthWords();
  const code = useEmailCode(steps.toCode);

  return (
    <div className="grid gap-2">
      <Button
        type="button"
        variant="ghost"
        size="xl"
        className="w-full"
        pending={code.isPending}
        onClick={() => (isEmail(email) ? code.mutate({ email: email.trim() }) : onMissing())}
      >
        {t('code-instead', 'Email me a code instead')}
      </Button>
      <ErrorLine error={code.error} />
    </div>
  );
};

/** The password, and the way out for someone who forgot it. */
const PasswordField = ({
  value,
  onChange,
  missing,
  forgot,
}: {
  value: string;
  onChange: (value: string) => void;
  missing: boolean;
  forgot: { pending: boolean; start: () => void };
}) => {
  const { t } = useAuthWords();

  return (
    <AuthField
      label={t('password')}
      type="password"
      autoComplete="current-password"
      value={value}
      onChange={onChange}
      error={missing && t('enter-your-password')}
      aside={
        <TextButton disabled={forgot.pending} onClick={forgot.start}>
          {t('forgot-password')}
        </TextButton>
      }
    />
  );
};

/** The call that checks the email and password, and where its answer leads. */
const usePassword = (steps: SignInSteps) => {
  const signedIn = useSignedIn();

  return useMutation(
    orpc.auth.signIn.mutationOptions({
      onSuccess: (answer) => ('user' in answer ? signedIn(answer) : steps.follow(answer)),
    }),
  );
};

/**
 * Email and password. An email that signs in at its company is asked for no password. Where each
 * organisation has its own members, an email several of them have asks for the organisation's
 * address too.
 */
export const PasswordSignIn = ({
  steps,
  given = '',
  signIn: { emailCode, byEmail },
  ofWorkspace = false,
}: {
  steps: SignInSteps;
  /** The address already typed on another form. */
  given?: string;
  signIn: SetupStatus['signIn'];
  /** It is the member's own password in the workspace this page names, not their account's. */
  ofWorkspace?: boolean;
}) => {
  const { t } = useAuthWords();
  const [email, setEmail] = useState(given);
  const [password, setPassword] = useState('');
  const [subdomain, setSubdomain] = useState('');
  const [submitted, setSubmitted] = useState<'email' | 'password' | null>(null);
  const company = useCompanyOf(email, byEmail);
  const forgot = useForgotPassword(steps, emailCode && !ofWorkspace);
  const signIn = usePassword(steps);

  const needsOrganization = subdomain !== '' || isApiError(signIn.error, 'ORGANIZATION_REQUIRED');

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();

    const elsewhere = await company.ask();

    if (elsewhere) return leaveToSignIn(elsewhere);

    setSubmitted('password');

    if (!isEmail(email) || !password) return;

    signIn.mutate({
      email: email.trim(),
      password,
      subdomain: subdomain.trim() || undefined,
      ...(ofWorkspace ? pageOrganization() : {}),
    });
  };

  return (
    <div className="grid gap-3">
      <AuthForm onSubmit={(event) => void submit(event)} className="grid gap-5">
        <AuthField
          label={t('email')}
          type="email"
          autoComplete="username webauthn"
          placeholder={t('email-example', 'name@company.com')}
          value={email}
          onChange={setEmail}
          onBlur={company.leave}
          hint={company.redirect && t('company-signs-in')}
          error={submitted !== null && !isEmail(email) && t('email-invalid')}
        />
        {!company.redirect && (
          <PasswordField
            value={password}
            onChange={setPassword}
            missing={submitted === 'password' && !password}
            forgot={{
              pending: forgot.pending,
              start: () => (isEmail(email) ? forgot.send(email.trim()) : setSubmitted('email')),
            }}
          />
        )}
        {needsOrganization && (
          <AuthField
            label={t('organization-address', 'Workspace address')}
            autoComplete="organization"
            placeholder="acme"
            value={subdomain}
            onChange={setSubdomain}
          />
        )}
        <ErrorLine error={signIn.error ?? forgot.error} />
        <SubmitButton pending={signIn.isPending} takesFocus={company.redirect !== null}>
          {company.redirect ? t('continue') : t('sign-in')}
        </SubmitButton>
      </AuthForm>
      {emailCode && !company.redirect && (
        <CodeInstead email={email} steps={steps} onMissing={() => setSubmitted('email')} />
      )}
    </div>
  );
};
