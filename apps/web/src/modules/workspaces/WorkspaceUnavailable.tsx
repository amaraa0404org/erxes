import { paths } from '~/lib/paths';
import { workspaceOrgId } from '@erxes/core-contract/client';
import { Button, buttonVariants, forgetWorkspaceStorage } from 'erxes-ui';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AuthShell } from '~/modules/auth/components/AuthParts';
import { useSetupStatus, useWorkspaceName } from '~/modules/auth/session';
import { WorkspaceSignIn } from '~/modules/auth/WorkspaceSignIn';
import { ScreenBack } from '~/modules/navigation/Back';
import { UnlessDeleted } from './delete/DeletedPage';
import { AccountFooter } from './WorkspaceChooser';

/**
 * They aren't a member there, or no longer: what the browser kept for it goes. Whoever has a
 * password there may still sign in to it, beside the account this browser is signed in with.
 */
const NotTheirs = () => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const setup = useSetupStatus(true).data;
  const { name } = useWorkspaceName(setup);
  const [signsIn, setSignsIn] = useState(false);

  useEffect(() => {
    if (workspaceOrgId) forgetWorkspaceStorage(workspaceOrgId);
  }, []);

  if (signsIn && setup && name !== null) return <WorkspaceSignIn setup={setup} name={name} />;

  return (
    <AuthShell title={t('unavailable-title')} subtitle={t('unavailable-subtitle')}>
      <ScreenBack />
      <a href={paths.home} className={buttonVariants({ size: 'lg' })}>
        {t('open-yours')}
      </a>
      {name !== null && (
        <Button variant="outline" size="lg" onClick={() => setSignsIn(true)}>
          {t('sign-in-here')}
        </Button>
      )}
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
