import type { ReactNode } from 'react';
import { AuthHeading } from './components/AuthParts';
import { CodeStep } from './CodeStep';
import { Mailbox } from './Mailbox';
import type { SignInSteps } from './signInFlow';
import { TwoFactorStep } from './TwoFactorStep';
import { useAuthWords } from './useAuthWords';

/** The link that sets a new password is on its way, if the address has an account. */
const LinkStep = ({ email, onBack }: { email: string; onBack: () => void }) => {
  const { t } = useAuthWords();

  return (
    <>
      <AuthHeading title={t('code-title')} />
      <output className="grid gap-4 text-sm">
        <Mailbox email={email} onChange={onBack} />
        {t('forgot-sent', { email })}
      </output>
    </>
  );
};

/** The step after the first one, such as a code or the second factor; else `children`. Each slides in. */
export const LaterSteps = ({ steps, children }: { steps: SignInSteps; children: ReactNode }) => {
  const { step, restart } = steps;

  return (
    <div
      key={step.at}
      className="grid animate-in gap-8 duration-300 fade-in slide-in-from-right-4 motion-reduce:animate-none"
    >
      {step.at === 'start' && children}
      {step.at === 'code' && (
        <CodeStep
          steps={steps}
          email={step.email}
          newPassword={step.newPassword}
          onBack={restart}
        />
      )}
      {step.at === 'link' && <LinkStep email={step.email} onBack={restart} />}
      {step.at === 'second' && <TwoFactorStep challenge={step.challenge} onBack={restart} />}
    </div>
  );
};
