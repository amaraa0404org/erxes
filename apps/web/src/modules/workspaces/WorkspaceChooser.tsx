import { useTranslation } from 'react-i18next';
import { usePersonUpdates } from '~/lib/live';
import { paths } from '~/lib/paths';
import { AuthShell, TextButton } from '~/modules/auth/components/AuthParts';
import { useSignOut } from '~/modules/auth/session';
import { ScreenBack } from '~/modules/navigation/Back';
import { DeletedWorkspaces } from './delete/DeletedWorkspaces';
import { WorkspaceList } from './WorkspaceList';
import type { Workspaces } from './workspaces';

/** Under a page outside the app: the person's profile, and the way out. */
export const AccountFooter = () => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const signOut = useSignOut();

  return (
    <div className="flex items-center justify-between gap-4">
      <a
        className="text-sm font-medium text-primary-text hover:underline"
        href={paths.personal.root}
      >
        {t('open-profile')}
      </a>
      <TextButton disabled={signOut.isPending} onClick={() => signOut.mutate()}>
        {t('sign-out')}
      </TextButton>
    </div>
  );
};

/**
 * Signed in to several workspaces on a page outside them: pick one. `path` is the page the
 * person was going to; it opens there.
 */
export const WorkspaceChooser = ({
  organizations,
  path,
  notice,
}: Pick<Workspaces, 'organizations'> & {
  path?: string;
  /** Why the chooser shows instead of the page asked for. */
  notice?: string;
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });

  usePersonUpdates();

  return (
    <AuthShell title={t('choose-title')} subtitle={notice}>
      {notice && <ScreenBack />}
      <WorkspaceList organizations={organizations} path={path} />
      <DeletedWorkspaces />
      <AccountFooter />
    </AuthShell>
  );
};
