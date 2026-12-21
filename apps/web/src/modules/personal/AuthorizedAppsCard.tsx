import type { AuthorizedApp } from '@erxes/core-contract';
import { messageOf, orpc } from '@erxes/core-contract/client';
import { IconApps, IconBan } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, RelativeDateDisplay, Spinner, useConfirm, useToast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { QueryState } from '~/components/QueryState';
import { WorkspaceBadge } from '~/modules/workspaces/WorkspaceBadge';
import { ProfileCard } from './ProfileSection';

const AuthorizedAppRow = ({
  app,
  revoking,
  onRevoke,
}: {
  app: AuthorizedApp;
  revoking: boolean;
  onRevoke: () => void;
}) => {
  const { t } = useTranslation('personal');
  const { confirm } = useConfirm();

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate font-medium">{app.clientName}</span>
          <Badge variant="secondary" size="sm">
            <WorkspaceBadge name={app.orgName} size="sm" />
            <span className="max-w-36 truncate">{app.orgName}</span>
          </Badge>
        </div>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
          {app.scope && <span>{app.scope}</span>}
          <span aria-hidden>·</span>
          <span>
            {t('authorizedPrefix')}{' '}
            <RelativeDateDisplay value={app.createdAt} render={<span />}>
              <RelativeDateDisplay.Value value={app.createdAt} />
            </RelativeDateDisplay>
          </span>
        </p>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        tone="destructive"
        disabled={revoking}
        onClick={() =>
          void confirm({
            message: t('confirmRevokeApp', { name: app.clientName }),
            options: {
              description: t('confirmRevokeAppHelp', { workspace: app.orgName }),
              okLabel: t('revoke'),
            },
          }).then(onRevoke)
        }
      >
        {revoking ? <Spinner size="sm" /> : <IconBan />}
        {t('revoke')}
      </Button>
    </li>
  );
};

/** Active OAuth and MCP app sessions granted by this person across all accessible workspaces. */
export const AuthorizedAppsCard = () => {
  const { t } = useTranslation('personal');
  const { toast } = useToast();
  const client = useQueryClient();
  const apps = useQuery(orpc.personal.authorizedApps.queryOptions());

  const revoke = useMutation(
    orpc.personal.revokeApp.mutationOptions({
      onSuccess: () => {
        void client.invalidateQueries({ queryKey: orpc.personal.authorizedApps.key() });
        toast({ title: t('appRevoked') });
      },
      onError: (error) => toast({ variant: 'destructive', title: messageOf(error) }),
    }),
  );

  return (
    <ProfileCard icon={IconApps} title={t('authorizedApps')} description={t('authorizedAppsHelp')}>
      <QueryState
        query={apps}
        className="py-4"
        isEmpty={(items) => items.length === 0}
        empty={<p className="text-sm text-muted-foreground">{t('noAuthorizedApps')}</p>}
      >
        {(items) => (
          <ul className="divide-y divide-border/70 border-t border-border/70 pt-1">
            {items.map((app) => (
              <AuthorizedAppRow
                key={`${app.orgId}:${app.familyId}`}
                app={app}
                revoking={
                  revoke.isPending &&
                  revoke.variables?.organizationId === app.orgId &&
                  revoke.variables?.familyId === app.familyId
                }
                onRevoke={() =>
                  revoke.mutate({ organizationId: app.orgId, familyId: app.familyId })
                }
              />
            ))}
          </ul>
        )}
      </QueryState>
    </ProfileCard>
  );
};
