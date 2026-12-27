import type { PersonalIdentity } from '@erxes/core-contract';
import {
  IconBuildingCommunity,
  IconCreditCard,
  IconDots,
  IconLogout,
  IconSettings,
  IconTrash,
} from '@tabler/icons-react';
import { Button, buttonVariants, cn, DropdownMenu } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import { useRoleWord } from '~/modules/settings/roles/useRoles';
import { AddWorkspace } from '~/modules/workspaces/add/AddWorkspace';
import { useRefreshWorkspaces } from '~/modules/workspaces/add/useRefreshWorkspaces';
import { deleteAddress, useDeleteLink } from '~/modules/workspaces/delete/deleteLink';
import { DeletedWorkspaces } from '~/modules/workspaces/delete/DeletedWorkspaces';
import { DeleteWorkspace } from '~/modules/workspaces/delete/DeleteWorkspace';
import { useLeaveWorkspace } from '~/modules/workspaces/useLeaveWorkspace';
import { WorkspaceBadge } from '~/modules/workspaces/WorkspaceBadge';
import { openWorkspace, signedInFirst, workspaceHref } from '~/modules/workspaces/workspaces';
import { PlainLink } from './personalLinks';
import { PROFILE_SURFACE, ProfileSection } from './ProfileSection';

type Membership = PersonalIdentity['organizations'][number];

/** One workspace: open it; its settings and leaving it are in its menu. */
const SpaceRow = ({
  membership,
  billingEnabled,
  onDelete,
}: {
  membership: Membership;
  billingEnabled: boolean;
  /** For an owner, where people delete workspaces themselves. */
  onDelete?: () => void;
}) => {
  const { t } = useTranslation('personal');
  const roleWord = useRoleWord();
  const { ask, leaving } = useLeaveWorkspace(useRefreshWorkspaces());
  const { name, logoUrl, role } = membership;

  return (
    <li className="flex flex-wrap items-center gap-3 p-4 sm:px-5">
      <WorkspaceBadge name={name} logoUrl={logoUrl} size="xl" />
      <span className="grid min-w-32 flex-1 gap-0.5">
        <span className="truncate text-sm font-semibold">{name}</span>
        <span className="text-xs text-muted-foreground">{roleWord(role)}</span>
      </span>

      <a
        href={workspaceHref(membership)}
        className={buttonVariants({ variant: 'outline', size: 'sm' })}
      >
        {t('open')}
      </a>
      <DropdownMenu>
        <DropdownMenu.Trigger
          render={
            <Button
              variant="ghost"
              size="icon"
              tone="muted"
              disabled={leaving}
              aria-label={t('spaceActions', { name })}
            />
          }
        >
          <IconDots />
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="end">
          <DropdownMenu.LinkItem
            render={<PlainLink to={workspaceHref(membership, paths.settings.general)} />}
          >
            <IconSettings />
            {t('spaceSettings')}
          </DropdownMenu.LinkItem>
          {billingEnabled && (
            <DropdownMenu.LinkItem
              render={<PlainLink to={workspaceHref(membership, paths.settings.billing)} />}
            >
              <IconCreditCard />
              {t('spaceBilling')}
            </DropdownMenu.LinkItem>
          )}
          <DropdownMenu.Item variant="destructive" onClick={() => ask(membership)}>
            <IconLogout />
            {t('leave')}
          </DropdownMenu.Item>
          {onDelete && (
            <DropdownMenu.Item variant="destructive" onClick={onDelete}>
              <IconTrash />
              {t('spaceDelete')}
            </DropdownMenu.Item>
          )}
        </DropdownMenu.Content>
      </DropdownMenu>
    </li>
  );
};

/** `/profile/workspaces`: every workspace the person belongs to, and every way into another. */
export const WorkspacesPage = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');
  const { organizations, billingEnabled, canCreate } = person;
  const [, setDeleteLink] = useDeleteLink();

  const askToDelete = ({ orgId, signIn }: Membership) =>
    signIn
      ? window.location.assign(signedInFirst(signIn, deleteAddress(orgId)))
      : void setDeleteLink({ delete: orgId });

  return (
    <ProfileSection to={paths.personal.workspaces} title={t('spaces')} icon={IconBuildingCommunity}>
      {organizations.length > 0 && (
        <ul className={cn(PROFILE_SURFACE, 'divide-y divide-border/70')}>
          {organizations.map((membership) => (
            <SpaceRow
              key={membership.orgId}
              membership={membership}
              billingEnabled={billingEnabled}
              onDelete={canCreate && membership.owner ? () => askToDelete(membership) : undefined}
            />
          ))}
        </ul>
      )}
      <section className="grid gap-3">
        <h2 className="text-base font-semibold tracking-tight">{t('addSpace')}</h2>
        <AddWorkspace person={person} onOpen={(orgId) => openWorkspace(orgId)} />
      </section>
      <DeletedWorkspaces className={PROFILE_SURFACE} />
      <DeleteWorkspace />
    </ProfileSection>
  );
};
