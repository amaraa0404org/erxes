import { IconSettings } from '@tabler/icons-react';
import { useAtomValue } from 'jotai';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { AssistantButton } from '~/modules/assistant/AssistantButton';
import { pickingState } from '~/modules/assistant/pickerSession';
import { useSession } from '~/modules/auth/session';
import { ChatButton } from '~/modules/chat/ChatButton';
import { FavoriteStar } from '~/modules/favorites/FavoriteStar';
import { NotificationsBell } from '~/modules/notifications/NotificationsBell';
import { GlobalSearch } from '~/modules/search/GlobalSearch';
import { WorkspaceBadge } from '~/modules/workspaces/WorkspaceBadge';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { WorkspaceSwitcher } from '~/modules/workspaces/WorkspaceSwitcher';
import { SETTINGS_APP, useCoreAppLabel, useNavApps } from './apps';
import { CoreTabAppSwitcher } from './CoreTabAppSwitcher';
import { CoreTabAppTabs } from './CoreTabAppTabs';
import {
  CoreTabActions,
  CoreTabBar,
  CoreTabCapsule,
  CoreTabCapsuleDivider,
  CoreTabDivider,
  CoreTabSettingsButton,
} from './CoreTabBar';
import { CoreTabPickerTab } from './CoreTabPickerTab';
import { useCoreTabVertical } from './coreTabSide';
import { barControl } from './coreTabStyles';
import { CapsuleSegment } from './CoreTabControls';
import { CoreTabTooltip } from './CoreTabTooltip';
import { CoreTabUserMenu } from './CoreTabUserMenu';
import { useAppTabs } from './useAppTabs';

/**
 * With linked organisations: the workspace and its settings joined in one capsule. The gear is
 * the bar's only one, and the current page on the workspace's settings.
 */
const WorkspaceCapsule = ({ active, onSettings }: { active: boolean; onSettings: () => void }) => {
  const { t } = useTranslation('common', { keyPrefix: 'navigation' });
  const vertical = useCoreTabVertical();
  const label = t('workspace-settings', 'Workspace settings');

  return (
    <CoreTabCapsule>
      <WorkspaceSwitcher compact={vertical} />
      <CoreTabCapsuleDivider />
      <CoreTabTooltip label={label}>
        <CapsuleSegment
          width="icon"
          aria-label={label}
          aria-current={active ? 'page' : undefined}
          onClick={onSettings}
        >
          <IconSettings className="size-4" />
        </CapsuleSegment>
      </CoreTabTooltip>
    </CoreTabCapsule>
  );
};

/** One organisation alone: its badge and name, opening home. */
const OrganizationHome = ({ name }: { name: string }) => {
  const vertical = useCoreTabVertical();

  return (
    <CoreTabTooltip label={name}>
      <Link
        to={paths.home}
        aria-label={name}
        className={barControl(vertical ? 'w-8' : 'px-1.5 sm:px-2')}
      >
        <WorkspaceBadge name={name} size="sm" />
        {!vertical && (
          <span className="hidden max-w-36 truncate sm:inline md:max-w-44">{name}</span>
        )}
      </Link>
    </CoreTabTooltip>
  );
};

/**
 * The only navigation core draws: the workspace, the app launcher and open app tabs,
 * then search, assistant, notifications and the person, as a bar or (sidebar layout) a rail of
 * icons. Each app draws its own sidebar. With linked organisations the workspace's settings sit
 * in its capsule and the person's in theirs; alone, the organisation's gear sits at the end.
 */
export const CoreTab = ({
  vertical = false,
  atEnd = false,
}: {
  vertical?: boolean;
  atEnd?: boolean;
}) => {
  const { organization } = useSession();
  const apps = useNavApps();
  const appLabel = useCoreAppLabel();
  const personal = useWorkspaces()?.enabled === true;
  const { routeApp, tabs, open, close, closeOthers, closeToRight, move } = useAppTabs(apps);
  const onSettings = routeApp?.id === SETTINGS_APP.id;
  const picking = useAtomValue(pickingState) !== null;

  return (
    <CoreTabBar vertical={vertical} atEnd={atEnd}>
      {personal ? (
        <WorkspaceCapsule active={onSettings} onSettings={() => open(SETTINGS_APP)} />
      ) : (
        <OrganizationHome name={organization.name} />
      )}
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
        {!personal && (
          <CoreTabSettingsButton
            label={appLabel(SETTINGS_APP)}
            active={onSettings}
            onClick={() => open(SETTINGS_APP)}
          />
        )}
        <CoreTabUserMenu profileActive={false} />
      </CoreTabActions>
    </CoreTabBar>
  );
};
