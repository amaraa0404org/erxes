import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import { AssistantButton } from '~/modules/assistant/AssistantButton';
import { FavoriteStar } from '~/modules/favorites/FavoriteStar';
import { NotificationsBell } from '~/modules/notifications/NotificationsBell';
import { GlobalSearch } from '~/modules/search/GlobalSearch';
import { useSession } from '~/modules/auth/session';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { WorkspaceSwitcher } from '~/modules/workspaces/WorkspaceSwitcher';
import { SETTINGS_APP, useCoreAppLabel, useNavApps } from './apps';
import { CoreTabAppSwitcher } from './CoreTabAppSwitcher';
import { CoreTabAppTabs } from './CoreTabAppTabs';
import {
  CoreTabActions,
  CoreTabBar,
  CoreTabBrand,
  CoreTabDivider,
  CoreTabSettingsButton,
} from './CoreTabBar';
import { CoreTabUserMenu } from './CoreTabUserMenu';
import { useAppTabs } from './useAppTabs';

/**
 * The only navigation core draws: brand, app switcher, open
 * app tabs, settings and the user menu, as a bar or (sidebar layout) a rail of icons.
 * Each app draws its own sidebar. With linked organisations the workspace's settings have a gear
 * beside the workspace switcher, and the gear at the end opens the person's Profile, outside
 * every organisation.
 */
export const CoreTab = ({
  vertical = false,
  atEnd = false,
}: {
  vertical?: boolean;
  atEnd?: boolean;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'navigation' });
  const { organization } = useSession();
  const apps = useNavApps();
  const appLabel = useCoreAppLabel();
  const personal = useWorkspaces()?.enabled === true;
  const { routeApp, tabs, open, close, closeOthers, closeToRight, move } = useAppTabs(apps);

  return (
    <CoreTabBar vertical={vertical} atEnd={atEnd}>
      <CoreTabBrand label={organization.name} to={paths.home} />
      <WorkspaceSwitcher compact={vertical} />
      {personal && (
        <>
          <CoreTabSettingsButton
            label={t('workspace-settings', 'Workspace settings')}
            active={routeApp?.id === SETTINGS_APP.id}
            onClick={() => open(SETTINGS_APP)}
          />
          <CoreTabDivider />
        </>
      )}
      <CoreTabAppSwitcher apps={apps} activeId={routeApp?.id} onSelect={open} />
      <CoreTabAppTabs
        tabs={tabs}
        activeId={routeApp?.id}
        onSelect={open}
        onClose={close}
        onCloseOthers={closeOthers}
        onCloseToRight={closeToRight}
        onMove={move}
      />
      <CoreTabActions>
        <FavoriteStar appLabel={routeApp && appLabel(routeApp)} />
        <GlobalSearch apps={[...apps, SETTINGS_APP]} appLabel={appLabel} onOpenApp={open} />
        <AssistantButton />
        <NotificationsBell />
        {personal ? (
          // Profile lives outside every organisation, so it loads as its own page.
          <CoreTabSettingsButton
            label={t('profile-settings', 'Profile settings')}
            active={false}
            onClick={() => window.location.assign(paths.personal.root)}
          />
        ) : (
          <CoreTabSettingsButton
            label={appLabel(SETTINGS_APP)}
            active={routeApp?.id === SETTINGS_APP.id}
            onClick={() => open(SETTINGS_APP)}
          />
        )}
        <CoreTabUserMenu />
      </CoreTabActions>
    </CoreTabBar>
  );
};
