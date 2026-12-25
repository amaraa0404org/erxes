import type { ReactNode } from 'react';
import { CodeStep } from './CodeStep';
import type { SignInSteps } from './signInFlow';
import { TwoFactorStep } from './TwoFactorStep';

/** The step after the first one, a code or the second factor; else `children`. Each slides in. */
export const LaterSteps = ({ steps, children }: { steps: SignInSteps; children: ReactNode }) => {
  const { step, restart } = steps;

  return (
    <div
      key={step.at}
      className="grid animate-in gap-8 duration-300 fade-in slide-in-from-right-4 motion-reduce:animate-none"
    >
      {step.at === 'start' && children}
      {step.at === 'code' && <CodeStep steps={steps} email={step.email} onBack={restart} />}
      {step.at === 'second' && <TwoFactorStep challenge={step.challenge} onBack={restart} />}
    </div>
  );
};
