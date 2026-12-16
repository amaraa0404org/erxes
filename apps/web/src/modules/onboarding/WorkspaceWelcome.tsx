import { orpc } from '@erxes/core-contract/client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { AuthShell, ErrorLine } from '~/modules/auth/components/AuthParts';
import { useSession } from '~/modules/auth/session';
import { WorkspaceBadge } from '~/modules/workspaces/WorkspaceBadge';

export const WorkspaceWelcome = () => {
  const { organization, user } = useSession();
  const { t } = useTranslation('personal');
  const navigate = useNavigate();
  const client = useQueryClient();

  const enter = useMutation(
    orpc.auth.onboarded.mutationOptions({
      onSuccess: (session) => {
        client.setQueryData(orpc.auth.me.queryKey(), session);
        void navigate(paths.home, { replace: true });
      },
    }),
  );

  if (user.onboardedAt) return <Navigate to={paths.home} replace />;

  return (
    <AuthShell title={t('welcome', { name: organization.name })} subtitle={t('welcomeHelp')}>
      <div className="flex items-center gap-3 rounded-lg border p-3">
        <WorkspaceBadge name={organization.name} size="xl" />
        <div className="grid min-w-0 text-sm">
          <span className="truncate font-medium">{organization.name}</span>
          <span className="truncate text-muted-foreground">
            {user.email} · {user.role}
          </span>
        </div>
      </div>
      <Button className="w-full" disabled={enter.isPending} onClick={() => enter.mutate()}>
        {t('enter')}
      </Button>
      <ErrorLine error={enter.error} />
      <a className="block text-center text-sm text-primary-text" href={paths.personal.workspaces}>
        {t('spaces')}
      </a>
    </AuthShell>
  );
};
