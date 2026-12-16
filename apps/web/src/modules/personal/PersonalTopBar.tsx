import type { PersonalIdentity } from '@erxes/core-contract';
import { IconUserCircle } from '@tabler/icons-react';
import { cn, usePageHotkey } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { modShortcut } from '~/lib/platform';
import { paths } from '~/lib/paths';
import type { BarPlace } from '~/modules/app/FramedShell';
import { AssistantPillFace, useAssistantPillClass } from '~/modules/assistant/AssistantPill';
import { CORE_APPS } from '~/modules/navigation/apps';
import { CoreTabAppTabs } from '~/modules/navigation/CoreTabAppTabs';
import {
  CoreTabActions,
  CoreTabBar,
  CoreTabBrand,
  CoreTabCapsule,
  CoreTabDivider,
  CoreTabSlash,
} from '~/modules/navigation/CoreTabBar';
import { useCoreTabVertical } from '~/modules/navigation/coreTabSide';
import { FRAMED_SURFACE } from '~/modules/navigation/coreTabStyles';
import { CoreTabTooltip } from '~/modules/navigation/CoreTabTooltip';
import { CoreTabUserMenu } from '~/modules/navigation/CoreTabUserMenu';
import { useAppTabs } from '~/modules/navigation/useAppTabs';
import { NotificationsBell } from '~/modules/notifications/NotificationsBell';
import { PersonalSearch } from '~/modules/search/PersonalSearch';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { WorkspaceSwitcher } from '~/modules/workspaces/WorkspaceSwitcher';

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

/** With no workspace tab open: a quiet note of where the person is, never a current page. */
const PersonalContext = () => {
  const { t } = useTranslation('common', { keyPrefix: 'navigation' });

  return (
    <span className="flex min-w-0 flex-1 items-center">
      <span
        className={cn(
          'hidden h-7 min-w-0 items-center gap-1.5 rounded-full border border-border/70 bg-background/60 px-2.5 text-xs text-muted-foreground sm:inline-flex',
          FRAMED_SURFACE,
        )}
      >
        <IconUserCircle aria-hidden className="size-3.5 shrink-0" />
        <span className="truncate">{t('personal-account', 'Personal account')}</span>
      </span>
    </span>
  );
};

/**
 * The tabs the person left open in their workspaces, each opening there; with none, a quiet
 * "Personal account" in their place (nothing in a rail).
 */
const WorkspaceTabs = () => {
  const { tabs, open, close, closeOthers, closeToRight, move } = useAppTabs(CORE_APPS);
  const vertical = useCoreTabVertical();

  if (!tabs.length) return vertical ? null : <PersonalContext />;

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
 * lists all of them, search and the bell reach across them, and the person's capsule is the
 * current page on Profile's own pages. One item at most is current: the switcher on
 * Workspaces, the assistant on its page, the person's profile everywhere else.
 */
export const PersonalTopBar = ({
  person,
  vertical,
  atEnd,
}: BarPlace & { person: PersonalIdentity }) => {
  const { t } = useTranslation('common', { keyPrefix: 'navigation' });
  const { pathname } = useLocation();
  const onAssistant = pathname === paths.personal.assistant;
  const onWorkspaces = pathname === paths.personal.workspaces;
  const linked = useWorkspaces()?.enabled === true;

  return (
    <CoreTabBar vertical={vertical} atEnd={atEnd}>
      <CoreTabBrand label={t('personal-account', 'Personal account')} to={paths.personal.root} />
      <CoreTabSlash />
      {linked && (
        <CoreTabCapsule>
          <WorkspaceSwitcher compact={vertical} active={onWorkspaces} />
        </CoreTabCapsule>
      )}
      <WorkspaceTabs />
      <CoreTabActions>
        <PersonalSearch />
        <AssistantLink active={onAssistant} />
        <NotificationsBell />
        <CoreTabDivider />
        <CoreTabUserMenu person={person} profileActive={!onAssistant && !onWorkspaces} />
      </CoreTabActions>
    </CoreTabBar>
  );
};
