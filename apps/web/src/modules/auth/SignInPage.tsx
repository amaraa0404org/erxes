import { useQueryState } from 'nuqs';
import { Button } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useAuthWords } from '~/modules/auth/useAuthWords';
import { AuthHeading, OrDivider } from './components/AuthParts';
import { AuthenticationLayout } from './components/AuthenticationLayout';
import { EmailStep } from './EmailStep';
import { type LoginMethod, LoginMethodForm, MethodButtons, type MethodLink } from './MethodButtons';
import { PasskeySignIn } from './PasskeySignIn';
import { PasswordSignIn } from './PasswordSignIn';
import { ProblemLine } from './ProblemLine';
import { type SetupStatus, useSignInProviders } from './session';
import { type SignInSteps, useSignInSteps } from './signInFlow';
import { LaterSteps } from './SignInSteps';

/** Why another service's sign-in didn't work, as it sent the person back here. */
const Problem = () => {
  const [problem] = useQueryState('problem');

  return problem ? <ProblemLine>{problem}</ProblemLine> : null;
};

/** Google and the like over the email form, or either alone when the server has just one. */
const Ways = ({
  signIn,
  links,
  onLogin,
  children,
}: {
  signIn: SetupStatus['signIn'];
  links: MethodLink[];
  onLogin: (method: LoginMethod) => void;
  children: ReactNode;
}) => {
  const providers = useSignInProviders();
  const others = signIn.methods.length + links.length + (providers.data?.providers.length ?? 0) > 0;

  return (
    <div className="grid gap-5">
      {others && (
        <div className="grid gap-2.5">
          <MethodButtons methods={signIn.methods} links={links} onLogin={onLogin} />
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
  const typed = steps.step.at === 'start' ? steps.step.email : '';
  const [given, setGiven] = useState<string | null>(null);

  if (signIn.password && (given !== null || !codeFirst)) {
    return <PasswordSignIn steps={steps} signIn={signIn} given={given ?? typed} />;
  }

  if (!signIn.emailCode) return null;

  return (
    <EmailStep label={t('continue')} given={typed} onSent={steps.toCode}>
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

/**
 * The one page to come in by: signing in, signing up where anyone may, and a forgotten password.
 * The server's ways in, then the steps they lead to.
 */
export const SignInPage = ({
  setup,
  problem = <Problem />,
  links = [],
}: {
  setup: SetupStatus;
  /** Why the person is here again, said in the page's own words. */
  problem?: ReactNode;
  links?: MethodLink[];
}) => {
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
        <AuthHeading title={setup.registration ? t('account-or-new-title') : t('account-title')} />
        {problem}
        <div className="grid gap-3">
          <Ways signIn={setup.signIn} links={links} onLogin={setLogin}>
            {(setup.signIn.password || setup.signIn.emailCode) && (
              <EmailWay setup={setup} steps={steps} />
            )}
          </Ways>
          <PasskeySignIn steps={steps} />
        </div>
      </LaterSteps>
    </AuthenticationLayout>
  );
};
