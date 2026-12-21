import type { PersonalIdentity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import {
  IconArrowUpRight,
  IconBuilding,
  IconBuildingCommunity,
  IconLogout,
  IconSettings,
  IconUnlink,
} from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Badge,
  Button,
  buttonVariants,
  Empty,
  forgetWorkspaceStorage,
  IconTip,
  useConfirm,
  useToast,
} from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import { ErrorLine } from '~/modules/auth/components/AuthParts';
import { WorkspaceBadge } from '~/modules/workspaces/WorkspaceBadge';
import { workspaceAddress } from '~/modules/workspaces/workspaces';
import { AddSpaceCard } from './AddSpaceCard';
import { PendingInvitationsCard } from './PendingInvitationsCard';
import { PlainLink } from './personalLinks';
import { ProfileCard, ProfileSection } from './ProfileSection';
import { WorkspaceBillingBadge } from './WorkspaceBillingBadge';

type Membership = PersonalIdentity['organizations'][number];

/** Destructive or secondary icon button wrapped in a tooltip and confirmation dialog. */
const ConfirmIconAction = ({
  label,
  tone,
  disabled,
  message,
  description,
  okLabel,
  onConfirm,
  children,
}: {
  label: string;
  tone: 'muted' | 'destructive';
  disabled: boolean;
  message: string;
  description: string;
  okLabel: string;
  onConfirm: () => void;
  children: ReactNode;
}) => {
  const { confirm } = useConfirm();

  return (
    <IconTip label={label}>
      <Button
        variant="ghost"
        size="icon"
        tone={tone}
        aria-label={label}
        disabled={disabled}
        onClick={() => void confirm({ message, options: { description, okLabel } }).then(onConfirm)}
      >
        {children}
      </Button>
    </IconTip>
  );
};

/** Action buttons for one workspace card: billing badge, open, settings, unlink, leave. */
const SpaceActions = ({
  membership,
  billingEnabled,
  unlinkable,
  busy,
  onUnlink,
  onLeave,
}: {
  membership: Membership;
  billingEnabled: boolean;
  unlinkable: boolean;
  busy: boolean;
  onUnlink: () => void;
  onLeave: () => void;
}) => {
  const { t } = useTranslation('personal');
  const { orgId, userId, name } = membership;
  const settingsLabel = t('configure', { name });

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
      {billingEnabled && <WorkspaceBillingBadge orgId={orgId} userId={userId} name={name} />}
      <Button
        variant="outline"
        size="sm"
        nativeButton={false}
        render={<PlainLink to={workspaceAddress(orgId)} />}
      >
        {t('open')}
        <IconArrowUpRight />
      </Button>
      <IconTip label={settingsLabel}>
        <a
          href={workspaceAddress(orgId, paths.settings.general)}
          aria-label={settingsLabel}
          className={buttonVariants({ size: 'icon', variant: 'ghost', tone: 'muted' })}
        >
          <IconSettings />
        </a>
      </IconTip>
      {unlinkable && (
        <ConfirmIconAction
          label={t('unlinkSpace', { name })}
          tone="muted"
          disabled={busy}
          message={t('confirmUnlink', { name })}
          description={t('confirmUnlinkHelp')}
          okLabel={t('unlink')}
          onConfirm={onUnlink}
        >
          <IconUnlink />
        </ConfirmIconAction>
      )}
      <ConfirmIconAction
        label={t('leaveSpace', { name })}
        tone="destructive"
        disabled={busy}
        message={t('confirmLeave', { name })}
        description={t('confirmLeaveHelp')}
        okLabel={t('leave')}
        onConfirm={onLeave}
      >
        <IconLogout />
      </ConfirmIconAction>
    </div>
  );
};

/** One workspace: open it, view billing standing, manage settings, unlink or leave. */
const SpaceCard = ({
  membership,
  billingEnabled,
  unlinkable,
  endsHomeSession,
  onChanged,
}: {
  membership: Membership;
  billingEnabled: boolean;
  unlinkable: boolean;
  endsHomeSession: boolean;
  onChanged: () => void;
}) => {
  const { t } = useTranslation('personal');
  const { toast } = useToast();
  const { orgId, name, role } = membership;

  const unlink = useMutation(
    orpc.personal.unlink.mutationOptions({
      onSuccess: () => {
        forgetWorkspaceStorage(orgId);
        onChanged();
      },
    }),
  );

  const leave = useMutation(
    orpc.personal.leave.mutationOptions({
      onSuccess: () => {
        forgetWorkspaceStorage(orgId);
        toast({ title: t('leftWorkspace', { name }) });

        if (endsHomeSession) window.location.assign(paths.home);
        else onChanged();
      },
    }),
  );

  const error = leave.error ?? unlink.error;

  return (
    <li className="group p-4 transition-colors hover:bg-muted/25 sm:px-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <a
          href={workspaceAddress(orgId)}
          className="flex min-w-0 flex-1 items-center gap-3.5 rounded-lg outline-none focus-visible:shadow-focus"
        >
          <WorkspaceBadge name={name} size="xl" />
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <span className="truncate text-sm font-semibold group-hover:text-primary-text">
              {name}
            </span>
            <Badge variant="secondary">{role}</Badge>
          </span>
        </a>
        <SpaceActions
          membership={membership}
          billingEnabled={billingEnabled}
          unlinkable={unlinkable}
          busy={unlink.isPending || leave.isPending}
          onUnlink={() => unlink.mutate({ organizationId: orgId })}
          onLeave={() => leave.mutate({ organizationId: orgId })}
        />
      </div>
      {error && (
        <div className="mt-2">
          <ErrorLine error={error} />
        </div>
      )}
    </li>
  );
};

const NoSpaces = () => {
  const { t } = useTranslation('personal');

  return (
    <Empty variant="outline">
      <Empty.Header>
        <Empty.Media variant="icon">
          <IconBuilding />
        </Empty.Media>
        <Empty.Title>{t('empty')}</Empty.Title>
        <Empty.Description>{t('emptyHelp')}</Empty.Description>
      </Empty.Header>
    </Empty>
  );
};

/** `/profile/workspaces`: pending invitations, every workspace the person belongs to, and adding more. */
export const WorkspacesPage = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');
  const client = useQueryClient();
  const refresh = () => void client.invalidateQueries({ queryKey: orpc.personal.key() });

  return (
    <ProfileSection
      to={paths.personal.workspaces}
      title={t('spaces')}
      icon={IconBuildingCommunity}
      help={t('spacesHelp')}
    >
      <PendingInvitationsCard onChanged={refresh} />
      {person.organizations.length > 0 ? (
        <ProfileCard
          title={t('yourWorkspaces')}
          description={t('spacesCount', { count: person.organizations.length })}
          icon={IconBuilding}
          badge={<Badge variant="muted">{person.organizations.length}</Badge>}
          bodyClassName="p-0"
        >
          <ul className="divide-y divide-border/70 border-t border-border/70">
            {person.organizations.map((membership, index) => (
              <SpaceCard
                key={membership.orgId}
                membership={membership}
                billingEnabled={person.billingEnabled}
                unlinkable={index > 0 || person.independent}
                endsHomeSession={!person.independent && index === 0}
                onChanged={refresh}
              />
            ))}
          </ul>
        </ProfileCard>
      ) : (
        <NoSpaces />
      )}
      <AddSpaceCard person={person} onLinked={refresh} />
    </ProfileSection>
  );
};
