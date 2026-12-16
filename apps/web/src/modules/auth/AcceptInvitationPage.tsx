import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Spinner } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { parseAsString, useQueryState } from 'nuqs';
import { orpc } from '@erxes/core-contract/client';
import { workspaceAddress } from '~/modules/workspaces/workspaces';
import { useSetupStatus } from './session';
import { SignInSteps } from './SignInPage';
import { NewPasswordForm, useEnterApp } from './NewPasswordForm';
import { AuthShell, BackToSignIn, ErrorLine } from './components/AuthParts';

/** Keep the signed invitation in this tab while the person signs in or registers. */
const InvitationLogin = ({ email }: { email: string }) => {
  const { t } = useTranslation('common', { keyPrefix: 'auth' });
  const [signup, setSignup] = useState(false);

  const register = useMutation(
    orpc.personal.register.mutationOptions({
      onSuccess: () => window.location.reload(),
    }),
  );

  return (
    <>
      {signup ? (
        <NewPasswordForm
          withName
          submitLabel={t('register')}
          pending={register.isPending}
          error={register.error}
          onSubmit={({ firstName, lastName, password }) =>
            register.mutate({
              email,
              password,
              fullName:
                [firstName, lastName].filter(Boolean).join(' ') || email.split('@')[0] || email,
            })
          }
        />
      ) : (
        <SignInSteps />
      )}
      <Button className="w-full" variant="outline" onClick={() => setSignup((value) => !value)}>
        {signup ? t('back-to-sign-in') : t('register')}
      </Button>
    </>
  );
};

/** The invitation link: who invited you where and which account will join. */
export const AcceptInvitationPage = () => {
  const { t } = useTranslation('common', { keyPrefix: 'auth' });
  const [token] = useQueryState('token', parseAsString.withDefault(''));
  const setup = useSetupStatus(true);

  const me = useQuery(
    orpc.personal.get.queryOptions({ retry: false, enabled: Boolean(setup.data?.multiOrg) }),
  );

  const join = useMutation(
    orpc.personal.join.mutationOptions({
      onSuccess: ({ orgId }) => window.location.assign(workspaceAddress(orgId)),
    }),
  );

  const logout = useMutation(
    orpc.auth.signOut.mutationOptions({ onSuccess: () => window.location.reload() }),
  );

  const info = useQuery(orpc.auth.invitation.queryOptions({ input: { token }, retry: false }));
  const enterApp = useEnterApp();
  const accept = useMutation(orpc.auth.acceptInvitation.mutationOptions({ onSuccess: enterApp }));

  if (setup.isError) return <ErrorLine error={setup.error} />;

  if (info.isPending || setup.isPending || (setup.data.multiOrg && me.isPending)) {
    return (
      <div className="flex h-svh items-center justify-center">
        <Spinner />
      </div>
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

  const { organization, inviter, email } = info.data;

  return (
    <AuthShell
      title={t('invite-title', 'Join {{organization}}', { organization })}
      subtitle={
        inviter ? t('invite-subtitle', '{{inviter}} invited {{email}}.', { inviter, email }) : email
      }
    >
      {me.data ? (
        <div className="grid gap-3 text-center text-sm">
          <p>{me.data.email}</p>
          {me.data.email.toLowerCase() === email.toLowerCase() ? (
            <Button disabled={join.isPending} onClick={() => join.mutate({ token })}>
              {t('invite-accept', 'Join')}
            </Button>
          ) : (
            <p>{t('different-account', 'Open this invitation with the invited email address.')}</p>
          )}
          <Button variant="outline" onClick={() => logout.mutate()}>
            {t('switch-account', 'Switch account')}
          </Button>
          <ErrorLine error={join.error ?? logout.error} />
        </div>
      ) : setup.data.registration ? (
        <InvitationLogin email={email} />
      ) : (
        <NewPasswordForm
          withName
          submitLabel={t('invite-accept', 'Join')}
          pending={accept.isPending}
          error={accept.error}
          onSubmit={(values) => accept.mutate({ token, ...values })}
        />
      )}
    </AuthShell>
  );
};
