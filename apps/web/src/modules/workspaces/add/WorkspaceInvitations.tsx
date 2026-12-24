import type { PendingInvitation } from '@erxes/core-contract';
import { messageOf, orpc } from '@erxes/core-contract/client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Spinner, useConfirm, useFormat, useToast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { WorkspaceBadge } from '../WorkspaceBadge';
import { useRefreshWorkspaces } from './useRefreshWorkspaces';

/** Asks before an invitation is declined: only an admin can send it again. */
const DeclineButton = ({ invitation }: { invitation: PendingInvitation }) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'add' });
  const { confirm } = useConfirm();
  const { toast } = useToast();
  const refresh = useRefreshWorkspaces();

  const decline = useMutation(
    orpc.personal.declineInvitation.mutationOptions({
      onSuccess: refresh,
      onError: (error) => toast({ variant: 'destructive', title: messageOf(error) }),
    }),
  );

  const ask = () =>
    void confirm({
      message: t('decline-title', { name: invitation.organization }),
      options: { description: t('decline-help'), okLabel: t('decline') },
    }).then(() => decline.mutate({ organizationId: invitation.orgId }));

  return (
    <Button variant="ghost" size="sm" tone="muted" disabled={decline.isPending} onClick={ask}>
      {t('decline')}
    </Button>
  );
};

const InvitationRow = ({
  invitation,
  onOpen,
}: {
  invitation: PendingInvitation;
  onOpen: (orgId: string) => void;
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'add' });
  const { toast } = useToast();
  const format = useFormat();
  const { orgId, organization, role, inviter, expiresAt } = invitation;

  const accept = useMutation(
    orpc.personal.acceptInvitation.mutationOptions({
      onSuccess: (joined) => onOpen(joined.orgId),
      onError: (error) => toast({ variant: 'destructive', title: messageOf(error) }),
    }),
  );

  const until = t('expires', { date: format.date(expiresAt) });

  return (
    <li className="flex flex-wrap items-center gap-3 p-4">
      <WorkspaceBadge name={organization} size="xl" />
      <div className="grid min-w-40 flex-1 gap-0.5">
        <span className="truncate text-sm font-semibold">{organization}</span>
        <span className="text-xs text-muted-foreground">
          {inviter ? t('invited-by', { name: inviter, role }) : t('invited-as', { role })} · {until}
        </span>
      </div>
      <div className="flex items-center gap-1">
        <DeclineButton invitation={invitation} />
        <Button
          size="sm"
          disabled={accept.isPending || accept.isSuccess}
          onClick={() => accept.mutate({ organizationId: orgId })}
        >
          {accept.isPending && <Spinner size="sm" />}
          {t('join')}
        </Button>
      </div>
    </li>
  );
};

/** Invitations sent to this person's email; nothing when there are none. */
export const WorkspaceInvitations = ({ onOpen }: { onOpen: (orgId: string) => void }) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'add' });
  const { data: invitations = [] } = useQuery(orpc.personal.invitations.queryOptions());

  if (!invitations.length) return null;

  return (
    <section className="grid gap-2">
      <h2 className="text-sm font-medium">{t('invitations', { count: invitations.length })}</h2>
      <ul className="divide-y rounded-lg border border-primary/25 bg-primary/5">
        {invitations.map((invitation) => (
          <InvitationRow key={invitation.orgId} invitation={invitation} onOpen={onOpen} />
        ))}
      </ul>
    </section>
  );
};
