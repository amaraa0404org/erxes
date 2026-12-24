import type { PersonalIdentity } from '@erxes/core-contract';
import {
  IconBuilding,
  IconBuildingCommunity,
  IconCreditCard,
  IconDots,
  IconLogout,
  IconPlus,
  IconSettings,
} from '@tabler/icons-react';
import { Badge, Button, buttonVariants, DropdownMenu } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import { AddWorkspace } from '~/modules/workspaces/add/AddWorkspace';
import { useRefreshWorkspaces } from '~/modules/workspaces/add/useRefreshWorkspaces';
import { useLeaveWorkspace } from '~/modules/workspaces/useLeaveWorkspace';
import { WorkspaceBadge } from '~/modules/workspaces/WorkspaceBadge';
import { openWorkspace, workspaceHref } from '~/modules/workspaces/workspaces';
import { PlainLink } from './personalLinks';
import { ProfileCard, ProfileSection } from './ProfileSection';

type Membership = PersonalIdentity['organizations'][number];

/** One workspace: open it; its settings and leaving it are in its menu. */
const SpaceRow = ({
  membership,
  billingEnabled,
}: {
  membership: Membership;
  billingEnabled: boolean;
}) => {
  const { t } = useTranslation('personal');
  const { ask, leaving } = useLeaveWorkspace(useRefreshWorkspaces());
  const { name, role } = membership;

  return (
    <li className="flex flex-wrap items-center gap-3 p-4 sm:px-5">
      <WorkspaceBadge name={name} size="xl" />
      <span className="grid min-w-32 flex-1 gap-0.5">
        <span className="truncate text-sm font-semibold">{name}</span>
        <span className="text-xs text-muted-foreground">{role}</span>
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
        </DropdownMenu.Content>
      </DropdownMenu>
    </li>
  );
};

/** `/profile/workspaces`: every workspace the person belongs to, and every way into another. */
export const WorkspacesPage = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');
  const { organizations, billingEnabled } = person;

  return (
    <ProfileSection
      to={paths.personal.workspaces}
      title={t('spaces')}
      icon={IconBuildingCommunity}
      help={t('spacesHelp')}
    >
      {organizations.length > 0 && (
        <ProfileCard
          title={t('yourWorkspaces')}
          icon={IconBuilding}
          badge={<Badge variant="muted">{organizations.length}</Badge>}
          bodyClassName="p-0"
        >
          <ul className="divide-y divide-border/70 border-t border-border/70">
            {organizations.map((membership) => (
              <SpaceRow
                key={membership.orgId}
                membership={membership}
                billingEnabled={billingEnabled}
              />
            ))}
          </ul>
        </ProfileCard>
      )}
      <ProfileCard icon={IconPlus} title={t('addSpace')} description={t('addSpaceHelp')}>
        <AddWorkspace person={person} onOpen={(orgId) => openWorkspace(orgId)} />
      </ProfileCard>
    </ProfileSection>
  );
};
