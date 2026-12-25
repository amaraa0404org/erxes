import { useAtomValue } from 'jotai';
import { useNarrowScreen } from '~/modules/appearance/useAppearance';
import { AssistantButton } from '~/modules/assistant/AssistantButton';
import { pickingState } from '~/modules/assistant/pickerSession';
import { ChatButton } from '~/modules/chat/ChatButton';
import { FavoriteStar } from '~/modules/favorites/FavoriteStar';
import { NotificationsBell } from '~/modules/notifications/NotificationsBell';
import { GlobalSearch } from '~/modules/search/GlobalSearch';
import { WorkspaceMenu, WorkspacesButton } from '~/modules/workspaces/WorkspaceMenu';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { SETTINGS_APP, useCoreAppLabel, useNavApps } from './apps';
import { CoreTabAppSwitcher } from './CoreTabAppSwitcher';
import { CoreTabAppTabs } from './CoreTabAppTabs';
import { CoreTabActions, CoreTabBar, CoreTabDivider, CoreTabSettingsButton } from './CoreTabBar';
import { CoreTabPickerTab } from './CoreTabPickerTab';
import { CoreTabUserMenu } from './CoreTabUserMenu';
import { useAppTabs } from './useAppTabs';

/**
 * The workspace's own bar: its name, the app launcher and open app tabs, then search,
 * assistant, notifications and settings, as a bar or (sidebar layout) a rail of icons. Each app
 * draws its own sidebar. The person sits at the end, unless the workspace rail holds them.
 */
export const CoreTab = ({
  vertical = false,
  atEnd = false,
}: {
  vertical?: boolean;
  atEnd?: boolean;
}) => {
  const apps = useNavApps();
  const appLabel = useCoreAppLabel();
  const workspaces = useWorkspaces();
  const narrow = useNarrowScreen();
  const personal = workspaces?.personal === true;
  const { routeApp, tabs, open, close, closeOthers, closeToRight, move } = useAppTabs(apps);
  const picking = useAtomValue(pickingState) !== null;

  return (
    <CoreTabBar vertical={vertical} atEnd={atEnd}>
      {personal && narrow && <WorkspacesButton state={workspaces} />}
      <WorkspaceMenu />
      <CoreTabAppSwitcher
        apps={apps}
        activeId={routeApp?.id}
        showLabel={tabs.length === 0}
        onSelect={open}
      />
      <CoreTabAppTabs
        tabs={tabs}
        activeId={picking ? undefined : routeApp?.id}
        onSelect={open}
        onClose={close}
        onCloseOthers={closeOthers}
        onCloseToRight={closeToRight}
        onMove={move}
        extraTab={
          picking && (
            <CoreTabPickerTab appLabel={routeApp && appLabel(routeApp)} index={tabs.length} />
          )
        }
      />
      <CoreTabActions>
        <FavoriteStar appLabel={routeApp && appLabel(routeApp)} />
        <GlobalSearch apps={[...apps, SETTINGS_APP]} appLabel={appLabel} onOpenApp={open} />
        {!picking && <AssistantButton />}
        <NotificationsBell />
        {!picking && <ChatButton />}
        <CoreTabDivider />
        <CoreTabSettingsButton
          label={appLabel(SETTINGS_APP)}
          active={routeApp?.id === SETTINGS_APP.id}
          onClick={() => open(SETTINGS_APP)}
        />
        {(!personal || narrow) && <CoreTabUserMenu />}
      </CoreTabActions>
    </CoreTabBar>
  );
};
