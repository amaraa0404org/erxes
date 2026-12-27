import type { PersonalIdentity } from '@erxes/core-contract';
import { IconHome } from '@tabler/icons-react';
import { buttonVariants, cn, useLeaveConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { isPlainClick } from '~/lib/isPlainClick';
import { HOME_ITSELF } from '~/lib/landing';
import { paths } from '~/lib/paths';
import { losesChanges } from '~/lib/useLeaveWarning';
import { linkHref, useLastWorkspace, workspaceAddress } from '~/modules/workspaces/workspaces';
import { CoreTabTooltip } from './CoreTabTooltip';

/**
 * The bar's second button. A link, so it opens in a new tab too, and whatever asks about unsaved
 * work when a link leaves the page asks here as well.
 */
const HomeLink = ({
  href,
  current = false,
  onGo,
}: {
  href: string;
  current?: boolean;
  /** Goes there itself, on a plain click; without it the link loads the page. */
  onGo?: () => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'navigation' });
  const label = t('home', 'Home');

  return (
    <CoreTabTooltip label={label}>
      <a
        href={href}
        aria-label={label}
        aria-current={current ? 'page' : undefined}
        className={cn(buttonVariants({ variant: 'nav', size: 'icon-lg' }), 'shrink-0')}
        onClick={(event) => {
          if (!onGo || !isPlainClick(event)) return;

          event.preventDefault();
          onGo();
        }}
      >
        <IconHome />
      </a>
    </CoreTabTooltip>
  );
};

/** This workspace's home. While parts of a page are picked (`picking`), the picker's tab is current. */
export const WorkspaceHome = ({ picking }: { picking: boolean }) => {
  const atHome = useLocation().pathname === paths.home;
  const navigate = useNavigate();
  const confirmLeave = useLeaveConfirm();

  return (
    <HomeLink
      href={linkHref(HOME_ITSELF)}
      current={atHome && !picking}
      onGo={() =>
        confirmLeave(losesChanges(), () => void navigate(paths.home, { replace: atHome }))
      }
    />
  );
};

/** On Profile, the home of the workspace used last; none for a person without a workspace. */
export const ProfileHome = ({ person }: { person: PersonalIdentity }) => {
  const workspace = useLastWorkspace(person.organizations);

  return workspace ? <HomeLink href={workspaceAddress(workspace.orgId, HOME_ITSELF)} /> : null;
};
