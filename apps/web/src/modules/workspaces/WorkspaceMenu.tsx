import { lazyNamed } from '~/lib/lazyNamed';
import { useSession } from '~/modules/auth/session';
import { BarMenu } from './BarMenu';
import { WorkspaceBadge } from './WorkspaceBadge';

const WorkspaceMenuItems = lazyNamed(() => import('./WorkspaceMenuItems'), 'WorkspaceMenuItems');

/** The workspace this page is in, first in the bar: the way to the others, and what is done to it. */
export const WorkspaceMenu = () => {
  const { name, logoUrl } = useSession().organization;

  return (
    <BarMenu name={name} badge={<WorkspaceBadge name={name} logoUrl={logoUrl} size="sm" />}>
      <WorkspaceMenuItems />
    </BarMenu>
  );
};
