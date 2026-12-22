import type { PersonalIdentity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { IconChevronDown } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, DropdownMenu, Spinner } from 'erxes-ui';
import { Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { lazyNamed } from '~/lib/lazyNamed';
import { paths } from '~/lib/paths';
import { useSession } from '~/modules/auth/session';
import { openPersonalPage } from '~/modules/personal/personalLinks';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { CoreTabCapsule, CoreTabCapsuleDivider } from './CoreTabBar';
import { useCoreTabSide } from './coreTabSide';
import { CapsuleSegment } from './CoreTabControls';
import { CoreTabTooltip } from './CoreTabTooltip';
import { type Identity, PersonAvatar } from './CoreTabUserAvatar';

// Loaded when the account menu first opens: the top bar is in every page's shell.
const CoreTabUserMenuPanel = lazyNamed(
  () => import('./CoreTabUserMenuPanel'),
  'CoreTabUserMenuPanel',
);

const AccountMenuContent = ({
  open,
  identity,
  personal,
}: {
  open: boolean;
  identity: Identity;
  personal: boolean;
}) => {
  const side = useCoreTabSide();

  return (
    <DropdownMenu.Content align="end" className="w-64 min-w-64!" side={side} sideOffset={8}>
      <Suspense fallback={<Spinner size="sm" className="mx-auto my-6" />}>
        {open && <CoreTabUserMenuPanel identity={identity} personal={personal} />}
      </Suspense>
    </DropdownMenu.Content>
  );
};

/** One organisation alone: the member's avatar opens the account menu. */
const MemberMenu = ({ identity }: { identity: Identity }) => {
  const { t: sidebarT } = useTranslation('common', { keyPrefix: 'sidebar' });
  const [open, setOpen] = useState(false);

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <CoreTabTooltip label={identity.label}>
        <DropdownMenu.Trigger
          render={
            <Button
              aria-label={sidebarT('profile')}
              className="relative shrink-0"
              size="icon-lg"
              variant="nav"
            />
          }
        >
          <PersonAvatar identity={identity} size="member" />
        </DropdownMenu.Trigger>
      </CoreTabTooltip>
      <AccountMenuContent open={open} identity={identity} personal={false} />
    </DropdownMenu>
  );
};

/**
 * With linked organisations: the person's capsule. Its first half, their avatar, opens their
 * profile (and is the current page on it); its second the account menu, which names them. It
 * replaces a separate gear. The avatar shows no name beside it, as the button is named
 * "Profile settings" and a label must hold what it shows.
 */
const PersonalAccountCapsule = ({
  identity,
  profileActive,
}: {
  identity: Identity;
  profileActive: boolean;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'navigation' });
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const profileLabel = t('profile-settings', 'Profile settings');
  const menuLabel = t('account-menu', 'Account menu');

  return (
    <CoreTabCapsule>
      <CoreTabTooltip label={profileLabel}>
        <CapsuleSegment
          width="icon"
          aria-label={profileLabel}
          aria-current={profileActive ? 'page' : undefined}
          onClick={() => openPersonalPage(paths.personal.root, (path) => void navigate(path))}
        >
          <PersonAvatar identity={identity} size="bar" />
        </CapsuleSegment>
      </CoreTabTooltip>
      <CoreTabCapsuleDivider />
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <CoreTabTooltip label={menuLabel}>
          <DropdownMenu.Trigger render={<CapsuleSegment width="chevron" aria-label={menuLabel} />}>
            <IconChevronDown className="size-3.5 text-muted-foreground" />
          </DropdownMenu.Trigger>
        </CoreTabTooltip>
        <AccountMenuContent open={open} identity={identity} personal />
      </DropdownMenu>
    </CoreTabCapsule>
  );
};

/** In a workspace: the member's session, named by the person's own profile when organisations link. */
const SessionUserMenu = ({ profileActive }: { profileActive: boolean }) => {
  const { user } = useSession();
  const { t } = useTranslation('common', { keyPrefix: 'sidebar' });
  const personal = useWorkspaces()?.enabled === true;
  const profile = useQuery(orpc.personal.get.queryOptions({ enabled: personal }));
  const name = profile.data?.fullName || user.fullName || user.email;

  const identity = {
    name,
    label: (personal ? name : user.fullName) || t('profile'),
    email: profile.data?.email ?? user.email,
    avatarUrl: profile.data?.avatarUrl ?? user.avatarUrl,
  };

  return personal ? (
    <PersonalAccountCapsule identity={identity} profileActive={profileActive} />
  ) : (
    <MemberMenu identity={identity} />
  );
};

/**
 * The person at the end of the top bar: in a workspace, or on Profile for `person`.
 * `profileActive` marks their profile as the page shown, on Profile's own pages.
 */
export const CoreTabUserMenu = ({
  person,
  profileActive = false,
}: {
  person?: PersonalIdentity;
  profileActive?: boolean;
}) => {
  if (!person) return <SessionUserMenu profileActive={profileActive} />;

  const name = person.fullName || person.email;

  return (
    <PersonalAccountCapsule
      identity={{ name, label: name, email: person.email, avatarUrl: person.avatarUrl }}
      profileActive={profileActive}
    />
  );
};
