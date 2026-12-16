import { paths } from '~/lib/paths';
import { workspaceOrgId } from '@erxes/core-contract/client';
import { buttonVariants, forgetWorkspaceStorage } from 'erxes-ui';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { AuthShell } from '~/modules/auth/components/AuthParts';

/**
 * Core refused this tab's organisation (`WORKSPACE_UNAVAILABLE`): the link or the member there
 * was revoked. What the browser kept for it goes, and the member picks another organisation.
 */
export const WorkspaceUnavailable = () => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });

  useEffect(() => {
    if (workspaceOrgId) forgetWorkspaceStorage(workspaceOrgId);
  }, []);

  return (
    <AuthShell
      title={t('unavailable-title', 'This workspace isn’t available')}
      subtitle={t(
        'unavailable-subtitle',
        'Your access there ended or its link was removed. Your other workspaces still work.',
      )}
    >
      <a href={paths.personal.workspaces} className={buttonVariants()}>
        {t('open-yours', 'Open your workspaces')}
      </a>
    </AuthShell>
  );
};
