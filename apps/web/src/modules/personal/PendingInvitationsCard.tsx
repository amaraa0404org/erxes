import type { PendingInvitation } from '@erxes/core-contract';
import { messageOf, orpc } from '@erxes/core-contract/client';
import { IconCheck, IconMail, IconX } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Spinner, useConfirm, useFormat, useToast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { WorkspaceBadge } from '~/modules/workspaces/WorkspaceBadge';
import { ProfileCard } from './ProfileSection';

const InvitationRow = ({
  invitation,
  busy,
  onAccept,
  onDecline,
}: {
  invitation: PendingInvitation;
  busy: boolean;
  onAccept: () => void;
  onDecline: () => void;
}) => {
  const { t } = useTranslation('personal');
  const format = useFormat();
  const { confirm } = useConfirm();

  const meta = [
    invitation.inviter ? t('invitedBy', { name: invitation.inviter }) : null,
    t('invitationExpires', { date: format.date(invitation.expiresAt) }),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 p-4 sm:px-5">
      <div className="flex min-w-0 flex-1 items-center gap-3.5">
        <WorkspaceBadge name={invitation.organization} size="xl" />
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-sm font-semibold">{invitation.organization}</span>
            <Badge variant="secondary">{invitation.role}</Badge>
          </div>
          <p className="truncate text-xs text-muted-foreground">{meta}</p>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Button type="button" size="sm" disabled={busy} onClick={onAccept}>
          {busy ? <Spinner size="sm" /> : <IconCheck />}
          {t('acceptInvitation')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          tone="muted"
          disabled={busy}
          onClick={() =>
            void confirm({
              message: t('confirmDeclineInvitation', { name: invitation.organization }),
              options: {
                description: t('confirmDeclineInvitationHelp'),
                okLabel: t('declineInvitation'),
              },
            }).then(onDecline)
          }
        >
          <IconX />
          {t('declineInvitation')}
        </Button>
      </div>
    </li>
  );
};

/** Pending workspace invitations addressed to this person's email. */
export const PendingInvitationsCard = ({ onChanged }: { onChanged: () => void }) => {
  const { t } = useTranslation('personal');
  const { toast } = useToast();
  const client = useQueryClient();
  const invitations = useQuery(orpc.personal.invitations.queryOptions());

  const refresh = () => {
    void client.invalidateQueries({ queryKey: orpc.personal.invitations.key() });
    onChanged();
  };

  const accept = useMutation(
    orpc.personal.acceptInvitation.mutationOptions({
      onSuccess: () => {
        toast({ title: t('invitationAccepted') });
        refresh();
      },
      onError: (error) => toast({ variant: 'destructive', title: messageOf(error) }),
    }),
  );

  const decline = useMutation(
    orpc.personal.declineInvitation.mutationOptions({
      onSuccess: () => {
        toast({ title: t('invitationDeclined') });
        refresh();
      },
      onError: (error) => toast({ variant: 'destructive', title: messageOf(error) }),
    }),
  );

  const items = invitations.data ?? [];

  if (items.length === 0) return null;

  return (
    <ProfileCard
      tone="accent"
      icon={IconMail}
      title={t('pendingInvitations')}
      description={t('pendingInvitationsHelp')}
      badge={<Badge variant="default">{items.length}</Badge>}
      bodyClassName="p-0"
    >
      <ul className="divide-y divide-primary/15 border-t border-primary/15">
        {items.map((invitation) => {
          const busy =
            (accept.isPending && accept.variables?.organizationId === invitation.orgId) ||
            (decline.isPending && decline.variables?.organizationId === invitation.orgId);

          return (
            <InvitationRow
              key={invitation.orgId}
              invitation={invitation}
              busy={busy}
              onAccept={() => accept.mutate({ organizationId: invitation.orgId })}
              onDecline={() => decline.mutate({ organizationId: invitation.orgId })}
            />
          );
        })}
      </ul>
    </ProfileCard>
  );
};
