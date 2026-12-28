import { useQueryState } from 'nuqs';
import { type ReactNode, useState } from 'react';
import { AuthHeading } from './components/AuthParts';
import { AuthenticationLayout } from './components/AuthenticationLayout';
import { type LoginMethod, LoginMethodForm } from './MethodButtons';
import { ProblemLine } from './ProblemLine';
import { type SignInSteps, useSignInSteps } from './signInFlow';
import { LaterSteps } from './SignInSteps';

/** Why another service's sign-in didn't work, as it sent the person back here. */
const Problem = () => {
  const [problem] = useQueryState('problem');

  return problem ? <ProblemLine>{problem}</ProblemLine> : null;
};

/** A sign-in page: the ways in under its title, then the steps they lead to. */
export const SignInFrame = ({
  title,
  problem = <Problem />,
  children,
}: {
  title: string;
  /** Why the person is here again, said in the page's own words. */
  problem?: ReactNode;
  children: (steps: SignInSteps, onLogin: (method: LoginMethod) => void) => ReactNode;
}) => {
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
        <AuthHeading title={title} />
        {problem}
        {children(steps, setLogin)}
      </LaterSteps>
    </AuthenticationLayout>
  );
};
