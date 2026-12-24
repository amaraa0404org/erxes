import { useQueryState } from 'nuqs';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { AuthHeading, ErrorLine, OrDivider } from './components/AuthParts';
import { AuthenticationLayout } from './components/AuthenticationLayout';
import { EmailStep } from './EmailStep';
import { type LoginMethod, LoginMethodForm, MethodButtons } from './MethodButtons';
import { PasswordSignIn } from './PasswordSignIn';
import { type SetupStatus, useSignInProviders } from './session';
import { type SignInSteps, useSignInSteps } from './signInFlow';
import { LaterSteps } from './SignInSteps';

/** Why another service's sign-in didn't work, as it sent the person back here. */
const Problem = () => {
  const [problem] = useQueryState('problem');

  return problem ? (
    <p
      role="alert"
      className="rounded-lg border border-destructive/25 bg-destructive/5 p-3 text-sm text-destructive-text"
    >
      {problem}
    </p>
  ) : null;
};

/** Google and the like over the email form, or either alone when the server has just one. */
const Ways = ({
  signIn,
  onLogin,
  children,
}: {
  signIn: SetupStatus['signIn'];
  onLogin: (method: LoginMethod) => void;
  children: ReactNode;
}) => {
  const providers = useSignInProviders();
  const others = signIn.methods.length + (providers.data?.providers.length ?? 0) > 0;

  return (
    <div className="grid gap-5">
      {others && (
        <div className="grid gap-2.5">
          <MethodButtons methods={signIn.methods} onLogin={onLogin} />
        </div>
      )}
      {others && children && <OrDivider />}
      {children}
    </div>
  );
};

/** The email form this server takes: with a password, or with a code alone. */
const emailWay = (signIn: SetupStatus['signIn'], steps: SignInSteps, label: string) => {
  if (signIn.password) return <PasswordSignIn steps={steps} emailCode={signIn.emailCode} />;

  return signIn.emailCode ? <EmailStep label={label} onSent={steps.toCode} /> : null;
};

/** Signing in: the server's ways in, then the steps they lead to. */
export const SignInPage = ({ setup }: { setup: SetupStatus }) => {
  const { t } = useTranslation('common', { keyPrefix: 'auth' });
  const steps = useSignInSteps();
  const [login, setLogin] = useState<LoginMethod | null>(null);

  if (login && steps.step.at === 'start' && !steps.opening) {
    return (
      <AuthenticationLayout>
        <LoginMethodForm method={login} steps={steps} onBack={() => setLogin(null)} />
      </AuthenticationLayout>
    );
  }

  return (
    <AuthenticationLayout>
      <LaterSteps steps={steps}>
        <AuthHeading
          title={setup.multiOrg ? t('account-title') : t('welcome')}
          subtitle={setup.multiOrg ? t('account-subtitle') : t('sign-in-to-continue')}
        />
        <Problem />
        <ErrorLine error={steps.arrivalError} />
        <Ways signIn={setup.signIn} onLogin={setLogin}>
          {emailWay(setup.signIn, steps, t('continue'))}
        </Ways>
        {setup.registration && (
          <p className="text-sm text-muted-foreground">
            {t('no-account')}{' '}
            <Link to={paths.register} className="font-medium text-primary-text hover:underline">
              {t('register')}
            </Link>
          </p>
        )}
      </LaterSteps>
    </AuthenticationLayout>
  );
};
