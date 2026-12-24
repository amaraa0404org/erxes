import { Spinner } from 'erxes-ui';
import type { ReactNode } from 'react';
import { CodeStep } from './CodeStep';
import { ProfileStep } from './ProfileStep';
import type { SignInSteps } from './signInFlow';
import { TwoFactorStep } from './TwoFactorStep';

/** The step after the first one: a code, a name, or the second factor; else `children`. */
export const LaterSteps = ({ steps, children }: { steps: SignInSteps; children: ReactNode }) => {
  const { step } = steps;

  if (steps.opening) return <Spinner area="lg" />;

  if (step.at === 'code') {
    return <CodeStep steps={steps} email={step.email} proof={step.proof} onBack={steps.restart} />;
  }

  if (step.at === 'profile') return <ProfileStep {...step} onDone={steps.enter} />;

  if (step.at === 'second') {
    return <TwoFactorStep challenge={step.challenge} onBack={steps.restart} />;
  }

  return children;
};
