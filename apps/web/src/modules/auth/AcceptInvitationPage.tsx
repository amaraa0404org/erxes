import { isApiError, orpc } from '@erxes/core-contract/client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { parseAsString, useQueryState } from 'nuqs';
import { FullScreenSpinner } from '~/components/FullScreen';
import { useAuthWords } from '~/modules/auth/useAuthWords';
import { workspaceAddress } from '~/modules/workspaces/workspaces';
import { AuthShell, BackToSignIn } from './components/AuthParts';
import { AuthenticationLayout } from './components/AuthenticationLayout';
import { IntroducePage } from './IntroducePage';
import { type Invitation, InvitationHeading, JoinAs, SignInToJoin } from './Invitation';
import { NewPasswordForm, useEnterApp } from './NewPasswordForm';
import { useSetupStatus } from './session';
import { SignInElsewhere } from './SignInElsewhere';

/** Joins the workspace and opens it. */
const useJoin = (token: string) => {
  const join = useMutation(
    orpc.personal.join.mutationOptions({
      onSuccess: ({ orgId }) => window.location.assign(workspaceAddress(orgId)),
    }),
  );

  return {
    pending: join.isPending || join.isSuccess,
    error: join.error,
    start: () => join.mutate({ token }),
  };
};

/** One organisation's own members: choose a password and come in. */
const SetPasswordToJoin = ({ invitation, token }: { invitation: Invitation; token: string }) => {
  const { t } = useAuthWords();
  const enterApp = useEnterApp();
  const accept = useMutation(orpc.auth.acceptInvitation.mutationOptions({ onSuccess: enterApp }));

  return (
    <AuthenticationLayout>
      <InvitationHeading {...invitation} />
      <NewPasswordForm
        withName
        submitLabel={t('invite-accept', 'Join')}
        pending={accept.isPending}
        error={accept.error}
        onSubmit={(values) => accept.mutate({ token, ...values })}
      />
    </AuthenticationLayout>
  );
};

/** The invitation link: who invited you where, and which account joins. */
export const AcceptInvitationPage = () => {
  const { t } = useAuthWords();
  const [token] = useQueryState('token', parseAsString.withDefault(''));
  const setup = useSetupStatus(true);
  const multiOrg = Boolean(setup.data?.multiOrg);
  const me = useQuery(orpc.personal.get.queryOptions({ retry: false, enabled: multiOrg }));
  const join = useJoin(token);
  const info = useQuery(orpc.auth.invitation.queryOptions({ input: { token }, retry: false }));

  if (setup.isError) return <AuthShell title={setup.error.message} />;

  if (info.isPending || setup.isPending || (multiOrg && me.isPending)) {
    return <FullScreenSpinner />;
  }

  if (isApiError(info.error, 'WORKSPACE_PAUSED')) {
    return (
      <AuthShell title={t('invite-closed', 'This workspace is closed for now')}>
        <BackToSignIn />
      </AuthShell>
    );
  }

  if (info.isError) {
    return (
      <AuthShell
        title={t('invite-invalid', 'This invitation link has expired')}
        subtitle={t(
          'invite-invalid-description',
          'It was used, replaced or is too old. Ask whoever invited you to send a new one.',
        )}
      >
        <BackToSignIn />
      </AuthShell>
    );
  }

  if (me.data && !me.data.fullName) return <IntroducePage person={me.data} />;

  if (me.data) return <JoinAs person={me.data} invitation={info.data} join={join} />;

  // The server people sign in at shows the invitation too, and joins with their click there.
  if (setup.data.signInPage) return <SignInElsewhere start={setup.data.signInPage} />;

  return multiOrg ? (
    <SignInToJoin setup={setup.data} invitation={info.data} />
  ) : (
    <SetPasswordToJoin invitation={info.data} token={token} />
  );
};
