import type { PersonalIdentity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { IconChevronDown, IconChevronRight, IconLogout } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Avatar, Badge, Button, cn, DropdownMenu } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { useSession, useSignOut } from '~/modules/auth/session';
import {
  openPersonalPage,
  PersonalPageLink,
  usePersonalPages,
} from '~/modules/personal/personalLinks';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { AccountMenuSettings } from './AccountMenuSettings';
import { CoreTabCapsule, CoreTabCapsuleDivider } from './CoreTabBar';
import { useCoreTabSide } from './coreTabSide';
import { CapsuleSegment } from './CoreTabControls';
import { CoreTabTooltip } from './CoreTabTooltip';

/** Who the menu is for: the person's own name with linked organisations, else the member's. */
interface Identity {
  /** The menu's heading. */
  name: string | null;
  /** The avatar's tooltip and initial. */
  label: string;
  email: string | null;
  avatarUrl?: string | null;
}

/** In the person's capsule, on the member's lone button, and at the head of the menu. */
const AVATAR_SIZES = {
  bar: 'size-5 text-3xs',
  member: 'size-6 text-xs',
  menu: 'size-9 text-sm',
} as const;

/**
 * A person, round: their picture, or their initial on a primary tint until it loads.
 * Organisations are square, so the two never read alike. Decorative: the button it sits on
 * is named, and in the menu their name is beside it.
 */
const PersonAvatar = ({
  identity,
  size,
}: {
  identity: Identity;
  size: keyof typeof AVATAR_SIZES;
}) => (
  <span
    aria-hidden
    className={cn(
      'group/avatar relative flex shrink-0 overflow-hidden rounded-full',
      AVATAR_SIZES[size],
    )}
  >
    {identity.avatarUrl && <Avatar.Image src={identity.avatarUrl} />}
    <span className="flex size-full items-center justify-center bg-primary/15 font-semibold text-primary-text uppercase group-has-data-loaded/avatar:hidden">
      {identity.label.charAt(0)}
    </span>
  </span>
);

/** The menu's head: who is signed in, opening their profile. */
const IdentityCard = ({ identity, personal }: { identity: Identity; personal: boolean }) => {
  const { t } = useTranslation('common', { keyPrefix: 'navigation' });

  return (
    <DropdownMenu.LinkItem
      render={
        personal ? (
          <PersonalPageLink to={paths.personal.root} />
        ) : (
          <Link to={paths.settings.profile} />
        )
      }
    >
      <span className="flex min-w-0 flex-1 items-center gap-3 py-1.5">
        <PersonAvatar identity={identity} size="menu" />
        <span className="grid min-w-0 flex-1 gap-0.5 text-left leading-tight">
          <span className="truncate text-sm font-semibold">{identity.name}</span>
          <span className="truncate text-xs text-muted-foreground">{identity.email}</span>
          {personal && (
            <Badge variant="secondary" size="sm" className="mt-0.5 w-fit">
              {t('personal-account', 'Personal account')}
            </Badge>
          )}
        </span>
      </span>
      <IconChevronRight />
    </DropdownMenu.LinkItem>
  );
};

/** With linked organisations: the person's own pages, under their name. */
const PersonalItems = () => {
  const [, ...pages] = usePersonalPages();

  return (
    <>
      <DropdownMenu.Separator />
      {pages.map(({ to, label, icon: Icon }) => (
        <DropdownMenu.LinkItem key={to} render={<PersonalPageLink to={to} />}>
          <Icon />
          {label}
        </DropdownMenu.LinkItem>
      ))}
    </>
  );
};

/**
 * What the account menu holds: who is signed in, the person's pages (with linked
 * organisations), theme, how records open, language, and sign out.
 */
const AccountMenuContent = ({ identity, personal }: { identity: Identity; personal: boolean }) => {
  const signOut = useSignOut();
  const { t } = useTranslation('organization');
  const side = useCoreTabSide();

  return (
    <DropdownMenu.Content align="end" className="w-64 min-w-64!" side={side} sideOffset={8}>
      <IdentityCard identity={identity} personal={personal} />
      {personal && <PersonalItems />}
      <DropdownMenu.Separator />
      <AccountMenuSettings />
      <DropdownMenu.Separator />
      <DropdownMenu.Item
        variant="destructive"
        disabled={signOut.isPending}
        onClick={() => signOut.mutate()}
      >
        <IconLogout />
        {t('logout')}
      </DropdownMenu.Item>
    </DropdownMenu.Content>
  );
};

/** One organisation alone: the member's avatar opens the account menu. */
const MemberMenu = ({ identity }: { identity: Identity }) => {
  const { t: sidebarT } = useTranslation('common', { keyPrefix: 'sidebar' });

  return (
    <DropdownMenu>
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
      <AccountMenuContent identity={identity} personal={false} />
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
      <DropdownMenu>
        <CoreTabTooltip label={menuLabel}>
          <DropdownMenu.Trigger render={<CapsuleSegment width="chevron" aria-label={menuLabel} />}>
            <IconChevronDown className="size-3.5 text-muted-foreground" />
          </DropdownMenu.Trigger>
        </CoreTabTooltip>
        <AccountMenuContent identity={identity} personal />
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
