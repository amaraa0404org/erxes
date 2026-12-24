import type { PersonalIdentity } from '@erxes/core-contract';
import { useQueryState } from 'nuqs';
import { useTranslation } from 'react-i18next';
import { nextPageQuery } from '~/lib/nextPage';
import { AuthShell } from '~/modules/auth/components/AuthParts';
import { AddWorkspace } from './add/AddWorkspace';
import { authorizeIn, isAuthorizeRequest } from './authorizeRequest';
import { AccountFooter } from './WorkspaceChooser';
import { openWorkspace } from './workspaces';

/**
 * Signed in and in no workspace yet: the invitations waiting, or a first workspace of one's own.
 * Someone on the way to connecting an app goes on to it from the workspace they get.
 */
export const FirstWorkspacePage = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'add' });
  const [next] = useQueryState('next', nextPageQuery.next);
  const name = person.firstName || person.fullName;

  return (
    <AuthShell
      title={name ? t('first-title-name', { name }) : t('first-title')}
      subtitle={person.canCreate ? t('first-subtitle') : t('first-subtitle-invited')}
    >
      <AddWorkspace
        first
        person={person}
        onOpen={(orgId) =>
          isAuthorizeRequest(next)
            ? window.location.assign(authorizeIn(next, orgId))
            : openWorkspace(orgId)
        }
      />
      <AccountFooter />
    </AuthShell>
  );
};
