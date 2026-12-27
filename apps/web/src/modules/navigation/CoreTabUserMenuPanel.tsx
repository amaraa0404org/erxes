import { IconChevronRight, IconLogout } from '@tabler/icons-react';
import { Badge, DropdownMenu } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { useSignOut } from '~/modules/auth/session';
import { PersonalPageLink, usePersonalPages } from '~/modules/personal/personalLinks';
import { AccountMenuSettings } from './AccountMenuSettings';
import { type Identity, PersonAvatar } from './CoreTabUserAvatar';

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
  const pages = usePersonalPages().filter(({ inMenu }) => inMenu);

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
 * organisations), theme, language, and sign out. Loaded when the menu opens.
 */
export const CoreTabUserMenuPanel = ({
  identity,
  personal,
}: {
  identity: Identity;
  personal: boolean;
}) => {
  const signOut = useSignOut();
  const { t } = useTranslation('organization');

  return (
    <>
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
    </>
  );
};
