import { useQueryState } from 'nuqs';
import { Button } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useAuthWords } from '~/modules/auth/useAuthWords';
import { Link } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { AuthHeading, OrDivider } from './components/AuthParts';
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

/**
 * The email form this server takes. A person types their email and gets a code; a password is one
 * press away. Where only members sign in, it is the email and the password at once.
 */
const EmailWay = ({ setup, steps }: { setup: SetupStatus; steps: SignInSteps }) => {
  const { t } = useAuthWords();
  const { signIn, multiOrg } = setup;
  const codeFirst = multiOrg && signIn.emailCode;
  const [given, setGiven] = useState<string | null>(null);

  if (signIn.password && (given !== null || !codeFirst)) {
    return <PasswordSignIn steps={steps} signIn={signIn} given={given ?? ''} />;
  }

  if (!signIn.emailCode) return null;

  return (
    <EmailStep label={t('continue')} onSent={steps.toCode}>
      {(email) =>
        signIn.password && (
          <Button variant="ghost" size="xl" className="w-full" onClick={() => setGiven(email)}>
            {t('use-password', 'Use a password')}
          </Button>
        )
      }
    </EmailStep>
  );
};

/** Signing in: the server's ways in, then the steps they lead to. */
export const SignInPage = ({ setup }: { setup: SetupStatus }) => {
  const { t } = useAuthWords();
  const steps = useSignInSteps();
  const [login, setLogin] = useState<LoginMethod | null>(null);

  if (login && steps.step.at === 'start') {
    return (
      <AuthenticationLayout>
        <LoginMethodForm method={login} steps={steps} onBack={() => setLogin(null)} />
      </AuthenticationLayout>
    );
  }

  return (
    <AuthenticationLayout>
      <LaterSteps steps={steps}>
        <AuthHeading title={setup.multiOrg ? t('account-title') : t('welcome')} />
        <Problem />
        <Ways signIn={setup.signIn} onLogin={setLogin}>
          {(setup.signIn.password || setup.signIn.emailCode) && (
            <EmailWay setup={setup} steps={steps} />
          )}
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
