import { useIsMutating } from '@tanstack/react-query';
import { lazyNamed, LoadingBoundary, Spinner, usePreviousHotkeyScope } from 'erxes-ui';
import { useAtom, useAtomValue } from 'jotai';
import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { orpc } from '@erxes/core-contract/client';
import { LANDING } from '~/lib/landing';
import { useSession } from '~/modules/auth/session';
import { usePluginTranslations } from '~/modules/plugins/pluginText';
import { usePlugins } from '~/modules/plugins/usePlugins';
import { usePlan } from '~/modules/plan/usePlan';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { EssentialsStep } from './components/EssentialsStep';
import { GoalStep } from './components/GoalStep';
import { LanguageStep } from './components/LanguageStep';
import { LookupFailed } from './components/LookupFailed';
import { OnboardingShell } from './components/OnboardingShell';
import { PasswordSection } from './components/PasswordSection';
import { WhoStep } from './components/WhoStep';
import { useOnboardingFlow } from './flow';
import { useNeedsOnboarding } from './OnboardingGuard';
import { startingName } from './profile';
import {
  type OnboardingStep,
  onboardingLandingState,
  onboardingStepState,
  useOnboardingScope,
} from './state/onboardingState';
import { useFinishOnboarding } from './useFinishOnboarding';
import { saveAnswerKey } from './useSaveAnswer';

const TeamStep = lazyNamed(() => import('./components/LastStep'), 'TeamStep');
const UpdatesStep = lazyNamed(() => import('./components/LastStep'), 'UpdatesStep');

const useWelcomeHotkeyScope = () => {
  const { setHotkeyScopeAndMemorizePreviousScope, goBackToPreviousHotkeyScope } =
    usePreviousHotkeyScope();

  useEffect(() => {
    setHotkeyScopeAndMemorizePreviousScope('welcome');

    return () => goBackToPreviousHotkeyScope();
  }, [setHotkeyScopeAndMemorizePreviousScope, goBackToPreviousHotkeyScope]);
};

const Step = ({
  step,
  name,
  onName,
  goal,
  onGoal,
  finish,
  move,
}: {
  step: OnboardingStep;
  name: string;
  onName: (name: string) => void;
  goal: string | null;
  onGoal: (goal: string) => void;
  finish: ReturnType<typeof useFinishOnboarding>;
  move: (offset: 1 | -1) => void;
}) => {
  const { owner, steps } = useOnboardingFlow();
  const next = () => move(1);
  const back = () => move(-1);

  if (step === 'language') return <LanguageStep onContinue={next} />;

  if (step === 'profile') {
    return <EssentialsStep name={name} onName={onName} onContinue={next} onBack={back} />;
  }

  if (step === 'who') {
    return <WhoStep onNext={next} onBack={step === steps[0] ? undefined : back} />;
  }

  if (step === 'goal') {
    return <GoalStep goal={goal} onGoal={onGoal} onNext={next} onBack={back} />;
  }

  return (
    <LoadingBoundary fallback={<Spinner />}>
      {owner ? (
        <TeamStep finish={finish} onBack={back} />
      ) : (
        <UpdatesStep finish={finish} onBack={back} />
      )}
    </LoadingBoundary>
  );
};

const GuidedOnboarding = ({ needsPassword }: { needsPassword: boolean }) => {
  usePluginTranslations();

  const { user } = useSession();
  const [name, setName] = useState(() => startingName(user));
  const [goal, setGoal] = useState<string | null>(null);
  const [passwordSaved, setPasswordSaved] = useState(false);
  const { registry } = usePlugins();
  const { steps } = useOnboardingFlow();
  const plan = usePlan();
  const [stored, setStep] = useAtom(onboardingStepState(useOnboardingScope()));
  const step = [stored, 'profile' as const].find((known) => steps.includes(known)) ?? 'who';
  const waitingForPassword = needsPassword && !passwordSaved;
  const passwordStep = waitingForPassword && step !== 'language';
  const index = steps.indexOf(step);
  const finish = useFinishOnboarding();
  const savingProfile = useIsMutating({ mutationKey: orpc.users.update.mutationKey() }) > 0;
  const savingGoal = useIsMutating({ mutationKey: saveAnswerKey('first_goal') }) > 0;

  const move = (offset: 1 | -1) => {
    if (finish.isPending || finish.isSuccess) return;

    setStep(steps[index + offset] ?? step);
  };

  return (
    <OnboardingShell
      step={passwordStep ? 'password' : step}
      hasPasswordStep={needsPassword || passwordSaved}
      canSkip={!waitingForPassword}
      name={name}
      goal={goal}
      finish={finish}
      busy={savingProfile || savingGoal}
    >
      <LookupFailed queries={[plan, registry]} />
      {passwordStep ? (
        <PasswordSection
          onBack={() => setStep('language')}
          onContinue={() => setPasswordSaved(true)}
        />
      ) : (
        <Step
          step={step}
          name={name}
          onName={setName}
          goal={goal}
          onGoal={setGoal}
          finish={finish}
          move={move}
        />
      )}
    </OnboardingShell>
  );
};

export const MainOnboarding = () => {
  const needsOnboarding = useNeedsOnboarding();
  const landing = useAtomValue(onboardingLandingState);
  const session = useSession();
  const { user } = session;

  // A person's own account has its password, or none, settled already.
  const hasPassword = useWorkspaces()?.personal === true || session.hasPassword;

  useWelcomeHotkeyScope();

  if (!needsOnboarding) return <Navigate to={landing} replace state={LANDING} />;

  // They signed in with another service: only an owner, whom nobody can let back in, needs one.
  const needsPassword = !hasPassword && user.role === 'owner';

  return <GuidedOnboarding key={user.id} needsPassword={needsPassword} />;
};
