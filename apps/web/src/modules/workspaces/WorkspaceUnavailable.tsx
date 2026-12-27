import { paths } from '~/lib/paths';
import { workspaceOrgId } from '@erxes/core-contract/client';
import { buttonVariants, forgetWorkspaceStorage } from 'erxes-ui';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { AuthShell } from '~/modules/auth/components/AuthParts';
import { ScreenBack } from '~/modules/navigation/Back';
import { UnlessDeleted } from './delete/DeletedPage';
import { AccountFooter } from './WorkspaceChooser';

/** They aren't a member there, or no longer: what the browser kept for it goes. */
const NotTheirs = () => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });

  useEffect(() => {
    if (workspaceOrgId) forgetWorkspaceStorage(workspaceOrgId);
  }, []);

  return (
    <AuthShell title={t('unavailable-title')} subtitle={t('unavailable-subtitle')}>
      <ScreenBack />
      <a href={paths.home} className={buttonVariants({ size: 'lg' })}>
        {t('open-yours')}
      </a>
      <AccountFooter />
    </AuthShell>
  );
};

/**
 * Core refused this tab's workspace (`WORKSPACE_UNAVAILABLE`): it was deleted, or it isn't theirs
 * to open. They pick another.
 */
export const WorkspaceUnavailable = () => (
  <UnlessDeleted>
    <NotTheirs />
  </UnlessDeleted>
);
