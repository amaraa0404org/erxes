import type { PersonalIdentity } from '@erxes/core-contract';
import { usePageHotkey } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { modShortcut } from '~/lib/platform';
import { paths } from '~/lib/paths';
import type { BarPlace } from '~/modules/app/FramedShell';
import { useNarrowScreen } from '~/modules/appearance/useAppearance';
import { AssistantPillFace, useAssistantPillClass } from '~/modules/assistant/AssistantPill';
import { CoreTabActions, CoreTabBar } from '~/modules/navigation/CoreTabBar';
import { useCoreTabVertical } from '~/modules/navigation/coreTabSide';
import { CoreTabTooltip } from '~/modules/navigation/CoreTabTooltip';
import { PersonUserMenu } from '~/modules/navigation/CoreTabUserMenu';
import { NotificationsBell } from '~/modules/notifications/NotificationsBell';
import { PersonalSearch } from '~/modules/search/PersonalSearch';
import { WorkspacesButton } from '~/modules/workspaces/WorkspaceMenu';
import { useWorkspaces } from '~/modules/workspaces/workspaces';

/** The person's assistant: its page here, ⌘/Ctrl J from anywhere on Profile. */
const AssistantLink = ({ active }: { active: boolean }) => {
  const { t } = useTranslation('common', { keyPrefix: 'navigation' });
  const navigate = useNavigate();
  const pillClass = useAssistantPillClass();
  const label = t('assistant', 'Assistant');

  usePageHotkey('mod+j', () => void navigate(paths.personal.assistant));

  return (
    <CoreTabTooltip
      label={t('assistant-shortcut', 'Assistant ({{shortcut}})', { shortcut: modShortcut('J') })}
    >
      <Link
        to={paths.personal.assistant}
        aria-label={label}
        aria-current={active ? 'page' : undefined}
        className={pillClass}
      >
        <AssistantPillFace />
      </Link>
    </CoreTabTooltip>
  );
};

/** Where a workspace's bar names the workspace: this is the person's own account. */
const PersonalTitle = () => {
  const { t } = useTranslation('personal');

  return useCoreTabVertical() ? null : (
    <span className="truncate px-1.5 text-sm font-semibold">{t('account')}</span>
  );
};

/**
 * Profile's bar: a workspace's, outside every one of them. Search and the bell reach across the
 * person's workspaces, which the rail beside it (or a sheet, on a narrow screen) opens.
 */
export const PersonalTopBar = ({
  person,
  vertical,
  atEnd,
}: BarPlace & { person: PersonalIdentity }) => {
  const { pathname } = useLocation();
  const narrow = useNarrowScreen();
  const workspaces = useWorkspaces();

  return (
    <CoreTabBar vertical={vertical} atEnd={atEnd}>
      {narrow && workspaces && <WorkspacesButton state={workspaces} />}
      <PersonalTitle />
      <CoreTabActions>
        <PersonalSearch />
        <AssistantLink active={pathname === paths.personal.assistant} />
        <NotificationsBell />
        {narrow && <PersonUserMenu person={person} />}
      </CoreTabActions>
    </CoreTabBar>
  );
};
