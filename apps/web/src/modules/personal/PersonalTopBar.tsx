import type { PersonalIdentity } from '@erxes/core-contract';
import { IconSparkles } from '@tabler/icons-react';
import { buttonVariants, cn, usePageHotkey } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { modShortcut } from '~/lib/platform';
import { paths } from '~/lib/paths';
import { CORE_APPS } from '~/modules/navigation/apps';
import { CoreTabAppTabs } from '~/modules/navigation/CoreTabAppTabs';
import {
  CoreTabActions,
  CoreTabBar,
  CoreTabBrand,
  CoreTabSettingsButton,
} from '~/modules/navigation/CoreTabBar';
import { CoreTabTooltip } from '~/modules/navigation/CoreTabTooltip';
import { CoreTabUserMenu } from '~/modules/navigation/CoreTabUserMenu';
import type { BarPlace } from '~/modules/app/FramedShell';
import { useAppTabs } from '~/modules/navigation/useAppTabs';
import { NotificationsBell } from '~/modules/notifications/NotificationsBell';
import { PersonalSearch } from '~/modules/search/PersonalSearch';
import { WorkspaceSwitcher } from '~/modules/workspaces/WorkspaceSwitcher';

/** The person's assistant: its page here, ⌘/Ctrl J from anywhere on Profile. */
const AssistantLink = ({ active }: { active: boolean }) => {
  const { t } = useTranslation('common', { keyPrefix: 'navigation' });
  const navigate = useNavigate();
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
        className={cn(buttonVariants({ size: 'icon', variant: 'nav' }), 'relative shrink-0')}
      >
        <IconSparkles className="size-4" />
      </Link>
    </CoreTabTooltip>
  );
};

/**
 * The tabs the person left open in their workspaces, each opening there; with none, a plain
 * "Personal account" in their place.
 */
const WorkspaceTabs = () => {
  const { t } = useTranslation('common', { keyPrefix: 'navigation' });
  const { tabs, open, close, closeOthers, closeToRight, move } = useAppTabs(CORE_APPS);

  if (!tabs.length) {
    return (
      <span className="min-w-0 flex-1 truncate px-2 text-sm font-medium text-muted-foreground">
        {t('personal-account', 'Personal account')}
      </span>
    );
  }

  return (
    <CoreTabAppTabs
      tabs={tabs}
      onSelect={open}
      onClose={close}
      onCloseOthers={closeOthers}
      onCloseToRight={closeToRight}
      onMove={move}
    />
  );
};

/**
 * Profile's top bar: the same bar a workspace draws, outside every organisation. The switcher
 * lists all of them, search and the bell reach across them, the gear is Profile's own.
 */
export const PersonalTopBar = ({
  person,
  vertical,
  atEnd,
}: BarPlace & { person: PersonalIdentity }) => {
  const { t } = useTranslation('common', { keyPrefix: 'navigation' });
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const onAssistant = pathname === paths.personal.assistant;
  const onWorkspaces = pathname === paths.personal.workspaces;

  return (
    <CoreTabBar vertical={vertical} atEnd={atEnd}>
      <CoreTabBrand label={t('personal-account', 'Personal account')} to={paths.personal.root} />
      <WorkspaceSwitcher compact={vertical} active={onWorkspaces} />
      <WorkspaceTabs />
      <CoreTabActions>
        <PersonalSearch />
        <AssistantLink active={onAssistant} />
        <NotificationsBell />
        <CoreTabSettingsButton
          label={t('profile-settings', 'Profile settings')}
          active={!onAssistant && !onWorkspaces}
          onClick={() => void navigate(paths.personal.root)}
        />
        <CoreTabUserMenu person={person} />
      </CoreTabActions>
    </CoreTabBar>
  );
};
