import type { PendingInvitation } from '@erxes/core-contract';
import { messageOf, orpc } from '@erxes/core-contract/client';
import { IconCheck } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, buttonVariants, cn, useFormat, useToast } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useRoleWord } from '~/modules/settings/roles/useRoles';
import { useRefreshWorkspaces } from './add/useRefreshWorkspaces';
import { WorkspaceBadge } from './WorkspaceBadge';
import { workspaceAddress } from './workspaces';

/**
 * Join or decline; declining asks once more in place, since only an admin can invite again. The
 * two pairs share their buttons, so the focus stays, and a second press of Decline takes it back.
 */
const Answer = ({
  invitation: { orgId, organization },
  onJoined,
}: {
  invitation: PendingInvitation;
  onJoined: () => void;
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'add' });
  const { toast } = useToast();
  const refresh = useRefreshWorkspaces();
  const [isDeclining, setIsDeclining] = useState(false);

  // An invitation withdrawn or over meanwhile leaves the list once it is read again.
  const onError = (error: Error) => {
    toast({ variant: 'destructive', title: messageOf(error) });
    refresh();
  };

  const accept = useMutation(
    orpc.personal.acceptInvitation.mutationOptions({
      onSuccess: () => {
        onJoined();
        refresh();
      },
      onError,
    }),
  );

  const decline = useMutation(
    orpc.personal.declineInvitation.mutationOptions({ onSuccess: refresh, onError }),
  );

  if (isDeclining) {
    return (
      <>
        <Button
          size="sm"
          variant="ghost"
          tone="muted"
          disabled={decline.isPending}
          onClick={() => setIsDeclining(false)}
        >
          {t('cancel')}
        </Button>
        <Button
          size="sm"
          variant="destructive"
          pending={decline.isPending || decline.isSuccess}
          aria-label={t('decline-title', { name: organization })}
          onClick={() => decline.mutate({ organizationId: orgId })}
        >
          {t('decline')}
        </Button>
      </>
    );
  }

  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        tone="muted"
        disabled={accept.isPending || accept.isSuccess}
        onClick={() => setIsDeclining(true)}
      >
        {t('decline')}
      </Button>
      <Button
        size="sm"
        pending={accept.isPending || accept.isSuccess}
        onClick={() => accept.mutate({ organizationId: orgId })}
      >
        {t('join')}
      </Button>
    </>
  );
};

/**
 * An invitation to a workspace, wherever one is answered: the workspace, who invites, as what,
 * until when, and Join and Decline. Once joined it says so and offers the way in.
 */
export const InvitationCard = ({
  invitation,
  joined,
  onJoined,
  onOpen,
}: {
  invitation: PendingInvitation;
  joined: boolean;
  onJoined: () => void;
  /** They follow the link into the workspace. */
  onOpen?: () => void;
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'add' });
  const format = useFormat();
  const roleWord = useRoleWord();
  const { orgId, organization, logoUrl, role, inviter, expiresAt } = invitation;

  return (
    <article
      aria-label={t('invitation-to', { name: organization })}
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-2.5 rounded-lg border px-3 py-2.5 transition-colors motion-reduce:transition-none',
        joined ? 'border-success/30 bg-success/5' : 'border-primary/25 bg-primary/5',
      )}
    >
      <span className="flex min-w-48 flex-1 items-center gap-3">
        <span className="relative flex shrink-0">
          <WorkspaceBadge name={organization} logoUrl={logoUrl} orgId={orgId} size="xl" />
          {joined && (
            <span className="absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full bg-success text-background ring-2 ring-background">
              <IconCheck className="size-3" />
            </span>
          )}
        </span>
        <span className="grid min-w-0 gap-1">
          <span className="line-clamp-2 text-sm leading-4 font-semibold wrap-anywhere">
            {organization}
          </span>
          {joined ? (
            <output className="text-xs text-success-text">{t('joined')}</output>
          ) : (
            <span className="flex flex-wrap gap-x-2 text-xs leading-4 wrap-anywhere text-muted-foreground">
              {inviter && <span>{t('from', { name: inviter })}</span>}
              <span>
                <span className="font-medium text-foreground/80">{roleWord(role)}</span>
                {' · '}
                {t('expires', { date: format.date(expiresAt, 'MMM d') })}
              </span>
            </span>
          )}
        </span>
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-1">
        {joined ? (
          <a
            href={workspaceAddress(orgId)}
            onClick={onOpen}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            {t('open')}
          </a>
        ) : (
          <Answer invitation={invitation} onJoined={onJoined} />
        )}
      </span>
    </article>
  );
};
