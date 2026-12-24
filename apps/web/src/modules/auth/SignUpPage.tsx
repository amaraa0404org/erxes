import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { AuthHeading, ErrorLine, OrDivider } from './components/AuthParts';
import { AuthenticationLayout } from './components/AuthenticationLayout';
import { EmailStep } from './EmailStep';
import { MethodButtons } from './MethodButtons';
import type { SetupStatus } from './session';
import { useSignInSteps } from './signInFlow';
import { LaterSteps } from './SignInSteps';

/** Signing up: prove an email, or bring one from another service, then say who you are. */
export const SignUpPage = ({ setup }: { setup: SetupStatus }) => {
  const { t } = useTranslation('common', { keyPrefix: 'auth' });
  const steps = useSignInSteps();
  const redirects = setup.signIn.methods.filter(({ kind }) => kind === 'redirect');

  return (
    <AuthenticationLayout>
      <LaterSteps steps={steps}>
        <AuthHeading
          title={t('register-title', 'Create your account')}
          subtitle={t('register-description')}
        />
        <ErrorLine error={steps.arrivalError} />
        <div className="grid gap-5">
          {redirects.length > 0 && (
            <>
              <div className="grid gap-2.5">
                <MethodButtons methods={redirects} onLogin={() => undefined} />
              </div>
              {setup.signIn.emailCode && <OrDivider />}
            </>
          )}
          {setup.signIn.emailCode && (
            <EmailStep
              label={t('continue-with-email', 'Continue with email')}
              onSent={steps.toCode}
            />
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          {t('have-account', 'Already have an account?')}{' '}
          <Link to={paths.home} className="font-medium text-primary-text hover:underline">
            {t('sign-in')}
          </Link>
        </p>
      </LaterSteps>
    </AuthenticationLayout>
  );
};
