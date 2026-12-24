import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CodeStep } from './CodeStep';
import { AuthShell, BackToSignIn } from './components/AuthParts';
import { AuthenticationLayout } from './components/AuthenticationLayout';
import { EmailStep } from './EmailStep';
import { useSignInSteps } from './signInFlow';
import { LaterSteps } from './SignInSteps';

/** A forgotten password on a person's account: a code, and the new password with it. */
export const RecoverAccountPage = () => {
  const { t } = useTranslation('common', { keyPrefix: 'auth' });
  const steps = useSignInSteps();
  const [email, setEmail] = useState<string | null>(null);

  if (steps.step.at !== 'start') {
    return (
      <AuthenticationLayout>
        <LaterSteps steps={steps}>{null}</LaterSteps>
      </AuthenticationLayout>
    );
  }

  if (email) {
    return (
      <AuthenticationLayout>
        <CodeStep newPassword steps={steps} email={email} onBack={() => setEmail(null)} />
      </AuthenticationLayout>
    );
  }

  return (
    <AuthShell
      title={t('forgot-title')}
      subtitle={t('forgot-code-subtitle', "We'll email you a code to choose a new one.")}
    >
      <EmailStep label={t('forgot-send-code', 'Email me a code')} onSent={setEmail} />
      <BackToSignIn />
    </AuthShell>
  );
};
