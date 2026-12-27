import { Button } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useAuthWords } from '~/modules/auth/useAuthWords';
import { OrDivider } from './components/AuthParts';
import { EmailStep } from './EmailStep';
import { type LoginMethod, MethodButtons, type MethodLink } from './MethodButtons';
import { PasskeySignIn } from './PasskeySignIn';
import { PasswordSignIn } from './PasswordSignIn';
import { type SetupStatus, useSignInProviders } from './session';
import type { SignInSteps } from './signInFlow';
import { SignInFrame } from './SignInFrame';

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
  problem,
  links = [],
}: {
  setup: SetupStatus;
  /** Why the person is here again, said in the page's own words. */
  problem?: ReactNode;
  links?: MethodLink[];
}) => {
  const { t } = useAuthWords();

  return (
    <SignInFrame
      title={setup.registration ? t('account-or-new-title') : t('account-title')}
      problem={problem}
    >
      {(steps, onLogin) => (
        <div className="grid gap-3">
          <Ways signIn={setup.signIn} links={links} onLogin={onLogin}>
            {(setup.signIn.password || setup.signIn.emailCode) && (
              <EmailWay setup={setup} steps={steps} />
            )}
          </Ways>
          <PasskeySignIn steps={steps} />
        </div>
      )}
    </SignInFrame>
  );
};
