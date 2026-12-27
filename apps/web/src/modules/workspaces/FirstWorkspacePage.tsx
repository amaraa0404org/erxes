import type { PersonalIdentity } from '@erxes/core-contract';
import { useQueryState } from 'nuqs';
import { useTranslation } from 'react-i18next';
import { usePersonUpdates } from '~/lib/live';
import { nextPageQuery } from '~/lib/nextPage';
import { paths } from '~/lib/paths';
import { AuthenticationLayout } from '~/modules/auth/components/AuthenticationLayout';
import { AuthHeading } from '~/modules/auth/components/AuthParts';
import { SignUpProgress } from '~/modules/auth/SignUpProgress';
import { AddWorkspace } from './add/AddWorkspace';
import { DeletedWorkspaces } from './delete/DeletedWorkspaces';
import { authorizeIn, isAuthorizeRequest } from './authorizeRequest';
import { AccountFooter } from './WorkspaceChooser';
import { openWorkspace } from './workspaces';

/** What became of the workspaces they were in: the one they only worked in, or the list of them. */
const Gone = ({ deleted: [first, another], locked }: PersonalIdentity) => {
  const { t } = useTranslation('workspace');

  if (first && !first.owned && !another && !locked.length)
    return <AuthHeading title={t('delete.was-deleted', { name: first.name })} />;

  return (
    <>
      <AuthHeading title={t('workspaces.yours')} />
      <DeletedWorkspaces all onRestored={() => window.location.assign(paths.home)} />
    </>
  );
};

/**
 * Signed in and in no workspace: the ones of theirs that were deleted, the invitations waiting, or a
 * first workspace of one's own.
 * Someone on the way to connecting an app goes on to it from the workspace they get.
 */
export const FirstWorkspacePage = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('workspace');
  const [next] = useQueryState('next', nextPageQuery.next);
  const name = person.firstName || person.fullName;
  const returning = person.deleted.length > 0 || person.locked.some(({ deleted }) => deleted);

  usePersonUpdates();

  return (
    <AuthenticationLayout>
      {returning ? (
        <Gone {...person} />
      ) : (
        <>
          {person.canCreate && <SignUpProgress step={2} />}
          <AuthHeading title={name ? t('add.first-title-name', { name }) : t('add.first-title')} />
        </>
      )}
      <AddWorkspace
        first={!returning}
        person={person}
        onOpen={(orgId) =>
          isAuthorizeRequest(next)
            ? window.location.assign(authorizeIn(next, orgId))
            : openWorkspace(orgId)
        }
      />
      <AccountFooter />
    </AuthenticationLayout>
  );
};
