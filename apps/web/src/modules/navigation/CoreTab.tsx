import { useAtomValue } from 'jotai';
import { AssistantButton } from '~/modules/assistant/AssistantButton';
import { pickingState } from '~/modules/assistant/pickerSession';
import { BranchInBar } from '~/modules/branch/BranchSlot';
import { ChatButton } from '~/modules/chat/ChatButton';
import { CreditsView } from '~/modules/extensions/CreditsView';
import { FavoriteStar } from '~/modules/favorites/FavoriteStar';
import { NotificationsBell } from '~/modules/notifications/NotificationsBell';
import { usePluginsAhead } from '~/modules/plugins/usePluginsAhead';
import { GlobalSearch } from '~/modules/search/GlobalSearch';
import { WorkspaceMenu } from '~/modules/workspaces/WorkspaceMenu';
import { WorkspaceBack } from './Back';
import { SETTINGS_APP, useCoreAppLabel, useNavApps } from './apps';
import { CoreTabAppSwitcher } from './CoreTabAppSwitcher';
import { CoreTabAppTabs } from './CoreTabAppTabs';
import { CoreTabActions, CoreTabBar, CoreTabDivider, CoreTabSettingsButton } from './CoreTabBar';
import { CoreTabPickerTab } from './CoreTabPickerTab';
import { CoreTabUserMenu } from './CoreTabUserMenu';
import { WorkspaceHome } from './HomeButton';
import { useAppTabs } from './useAppTabs';

/**
 * The workspace's own bar: the way back, Home, its name, the app launcher and open app tabs, then search,
 * assistant, notifications and settings, as a bar or (sidebar layout) a rail of icons. Each app
 * draws its own sidebar. The person sits at the end.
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
  const { routeApp, tabs, pageOf, open, close, closeOthers, closeToRight, move } = useAppTabs(apps);
  const picking = useAtomValue(pickingState) !== null;

  usePluginsAhead();

  return (
    <CoreTabBar
      vertical={vertical}
      atEnd={atEnd}
      back={<WorkspaceBack apps={apps} />}
      home={<WorkspaceHome picking={picking} />}
    >
      <WorkspaceMenu />
      {!vertical && <BranchInBar />}
      <CoreTabAppSwitcher
        apps={apps}
        activeId={routeApp?.id}
        showLabel={tabs.length === 0}
        pageOf={pageOf}
        onSelect={open}
      />
      <CoreTabAppTabs
        tabs={tabs}
        activeId={picking ? undefined : routeApp?.id}
        pageOf={pageOf}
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
        <GlobalSearch
          apps={[...apps, SETTINGS_APP]}
          appLabel={appLabel}
          pageOf={pageOf}
          onOpenApp={open}
        />
        {!picking && <CreditsView placement={vertical ? 'rail' : 'topbar'} />}
        {!picking && <AssistantButton />}
        <NotificationsBell />
        {!picking && <ChatButton />}
        <CoreTabDivider />
        <CoreTabSettingsButton
          label={appLabel(SETTINGS_APP)}
          active={routeApp?.id === SETTINGS_APP.id}
          onClick={() => open(SETTINGS_APP)}
        />
        <CoreTabUserMenu />
      </CoreTabActions>
    </CoreTabBar>
  );
};
