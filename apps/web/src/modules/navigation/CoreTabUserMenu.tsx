import type { PersonalIdentity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { Button, DropdownMenu, Spinner } from 'erxes-ui';
import { Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { lazyNamed } from '~/lib/lazyNamed';
import { useSession } from '~/modules/auth/session';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { useCoreTabSide } from './coreTabSide';
import { CoreTabTooltip } from './CoreTabTooltip';
import { type Identity, PersonAvatar } from './CoreTabUserAvatar';

// Loaded when the account menu first opens: the top bar is in every page's shell.
const CoreTabUserMenuPanel = lazyNamed(
  () => import('./CoreTabUserMenuPanel'),
  'CoreTabUserMenuPanel',
);

/** The person's avatar, opening the account menu. */
const AccountMenu = ({ identity, personal }: { identity: Identity; personal: boolean }) => {
  const { t } = useTranslation('common', { keyPrefix: 'navigation' });
  const side = useCoreTabSide();
  const [open, setOpen] = useState(false);

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <CoreTabTooltip label={identity.label}>
        <DropdownMenu.Trigger
          render={
            <Button
              aria-label={t('account-menu', 'Account menu')}
              className="relative shrink-0"
              size="icon-lg"
              variant="nav"
            />
          }
        >
          <PersonAvatar identity={identity} size="bar" />
        </DropdownMenu.Trigger>
      </CoreTabTooltip>
      <DropdownMenu.Content align="end" className="w-64 min-w-64!" side={side} sideOffset={8}>
        <Suspense fallback={<Spinner size="sm" className="mx-auto my-6" />}>
          {open && <CoreTabUserMenuPanel identity={identity} personal={personal} />}
        </Suspense>
      </DropdownMenu.Content>
    </DropdownMenu>
  );
};

/** On Profile: the person's own account. */
export const PersonUserMenu = ({ person }: { person: PersonalIdentity }) => {
  const name = person.fullName || person.email;

  return (
    <AccountMenu
      personal
      identity={{ name, label: name, email: person.email, avatarUrl: person.avatarUrl }}
    />
  );
};

/** In a workspace: the member, named by the person's own profile when they have one. */
export const CoreTabUserMenu = () => {
  const { user } = useSession();
  const personal = useWorkspaces()?.personal === true;
  const profile = useQuery(orpc.personal.get.queryOptions({ enabled: personal }));
  const { t } = useTranslation('common', { keyPrefix: 'sidebar' });
  const name = profile.data?.fullName || user.fullName || user.email || t('profile');

  return (
    <AccountMenu
      personal={personal}
      identity={{
        name,
        label: name,
        email: profile.data?.email ?? user.email,
        avatarUrl: profile.data?.avatarUrl ?? user.avatarUrl,
      }}
    />
  );
};
