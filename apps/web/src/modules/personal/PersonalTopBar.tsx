import type { PersonalIdentity } from '@erxes/core-contract';
import { usePageHotkey } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { modShortcut } from '~/lib/platform';
import { paths } from '~/lib/paths';
import type { BarPlace } from '~/modules/app/FramedShell';
import { AssistantPillFace, useAssistantPillClass } from '~/modules/assistant/AssistantPill';
import { ProfileBack } from '~/modules/navigation/Back';
import { CoreTabActions, CoreTabBar } from '~/modules/navigation/CoreTabBar';
import { CoreTabTooltip } from '~/modules/navigation/CoreTabTooltip';
import { PersonUserMenu } from '~/modules/navigation/CoreTabUserMenu';
import { ProfileHome } from '~/modules/navigation/HomeButton';
import { NotificationsBell } from '~/modules/notifications/NotificationsBell';
import { PersonalSearch } from '~/modules/search/PersonalSearch';
import { BarMenu } from '~/modules/workspaces/BarMenu';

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

/**
 * Profile's bar: a workspace's, outside every one of them. Search and the bell reach across the
 * person's workspaces, which the menu under its title opens.
 */
export const PersonalTopBar = ({
  person,
  vertical,
  atEnd,
}: BarPlace & { person: PersonalIdentity }) => {
  const { pathname } = useLocation();
  const { t } = useTranslation('personal');

  return (
    <CoreTabBar
      vertical={vertical}
      atEnd={atEnd}
      back={<ProfileBack person={person} />}
      home={<ProfileHome person={person} />}
    >
      <BarMenu name={t('account')} />
      <CoreTabActions>
        <PersonalSearch />
        <AssistantLink active={pathname === paths.personal.assistant} />
        <NotificationsBell />
        <PersonUserMenu person={person} />
      </CoreTabActions>
    </CoreTabBar>
  );
};
