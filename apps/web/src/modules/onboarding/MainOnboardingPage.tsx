import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { WorkspaceWelcome } from './WorkspaceWelcome';
import { MainOnboarding } from './MainOnboarding';

export const MainOnboardingPage = () => (
  <div className="min-h-screen w-full bg-background">
    {useWorkspaces()?.enabled ? <WorkspaceWelcome /> : <MainOnboarding />}
  </div>
);
