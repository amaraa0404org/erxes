import type { PersonalIdentity } from '@erxes/core-contract';
import { useTranslation } from 'react-i18next';
import { AuthShell } from '~/modules/auth/components/AuthParts';
import { useRoleWord } from '~/modules/settings/roles/useRoles';
import { authorizeIn } from './authorizeRequest';
import { WorkspaceBadge } from './WorkspaceBadge';
import { AccountFooter } from './WorkspaceChooser';

/**
 * An app asks to sign in with erxes and the person is in several workspaces: which one it gets.
 * `next` is the app's request, answered as their member there.
 */
export const ConnectWorkspacePage = ({
  person,
  next,
}: {
  person: PersonalIdentity;
  next: string;
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const roleWord = useRoleWord();

  return (
    <AuthShell title={t('connect-title')}>
      <ul aria-label={t('yours')} className="divide-y overflow-hidden rounded-lg border">
        {person.organizations.map(({ orgId, name, role }) => (
          <li key={orgId}>
            <a
              href={authorizeIn(next, orgId)}
              className="flex items-center gap-3 p-3 text-sm outline-none hover:bg-accent focus-visible:bg-accent"
            >
              <WorkspaceBadge name={name} size="xl" />
              <span className="grid min-w-0 flex-1">
                <span className="truncate font-medium">{name}</span>
                <span className="truncate text-xs text-muted-foreground">{roleWord(role)}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
      <AccountFooter />
    </AuthShell>
  );
};
