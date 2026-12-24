import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { useSession } from '~/modules/auth/session';
import { useIsClosed } from '~/modules/plan/usePlan';
import { useWorkspaces } from '~/modules/workspaces/workspaces';

/**
 * Whether the member still has the welcome steps to do. Someone joining with an account of their
 * own has already set themselves up; only the owner of a new workspace has it to set up.
 */
export const useNeedsOnboarding = () => {
  const { user } = useSession();
  const hasAccount = useWorkspaces()?.personal ?? false;
  // Nothing can be set up while it is closed.
  const closed = useIsClosed();

  return !closed && !user.onboardedAt && (!hasAccount || user.role === 'owner');
};

export const OnboardingGuard = ({ children }: { children: ReactNode }) => {
  const needsOnboarding = useNeedsOnboarding();

  if (needsOnboarding) {
    return <Navigate to={paths.welcome} replace />;
  }

  return <>{children}</>;
};
