import { useBillingEnabled } from '~/modules/extensions/useExtensionSlots';
import { NotificationsBell } from '~/modules/notifications/NotificationsBell';
import { WorkspaceMenu } from '~/modules/workspaces/WorkspaceMenu';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { WorkspaceBack } from './Back';
import { CoreTabActions, CoreTabBar } from './CoreTabBar';
import { CoreTabUserMenu } from './CoreTabUserMenu';

/**
 * The bar of a closed workspace, in `CoreTab`'s place: only what still works there. The bell and
 * the menu's other workspaces are the person's own, so a member without an account has neither.
 */
export const ClosedBar = ({ vertical, atEnd }: { vertical: boolean; atEnd: boolean }) => {
  const personal = useWorkspaces()?.personal === true;
  const billing = useBillingEnabled();

  return (
    <CoreTabBar vertical={vertical} atEnd={atEnd} back={<WorkspaceBack apps={[]} />} home={null}>
      {(personal || billing) && <WorkspaceMenu />}
      <CoreTabActions>
        {personal && <NotificationsBell />}
        <CoreTabUserMenu />
      </CoreTabActions>
    </CoreTabBar>
  );
};
