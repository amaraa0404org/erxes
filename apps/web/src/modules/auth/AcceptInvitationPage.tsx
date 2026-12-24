import type { PersonalIdentity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Spinner } from 'erxes-ui';
import { parseAsString, useQueryState } from 'nuqs';
import { useTranslation } from 'react-i18next';
import { workspaceAddress } from '~/modules/workspaces/workspaces';
import {
  AuthHeading,
  AuthShell,
  BackToSignIn,
  ErrorLine,
  OrDivider,
  SubmitButton,
} from './components/AuthParts';
import { AuthenticationLayout } from './components/AuthenticationLayout';
import { useEmailCode } from './EmailStep';
import { MethodButtons } from './MethodButtons';
import { NewPasswordForm, useEnterApp } from './NewPasswordForm';
import { type SetupStatus, useSetupStatus, useSignOut } from './session';
import { useSignInSteps } from './signInFlow';
import { LaterSteps } from './SignInSteps';

type Invitation = Awaited<ReturnType<typeof orpc.auth.invitation.call>>;

const InvitationHeading = ({ organization, inviter, email }: Invitation) => {
  const { t } = useTranslation('common', { keyPrefix: 'auth' });

  return (
    <AuthHeading
      title={t('invite-title', 'Join {{organization}}', { organization })}
      subtitle={
        inviter
          ? t('invite-subtitle', '{{inviter}} invited {{email}}.', { inviter, email })
          : t('invite-subtitle-plain', '{{email}} is invited.', { email })
      }
    />
  );
};

/** Joins the workspace and opens it. */
const useJoin = (token: string) => {
  const join = useMutation(
    orpc.personal.join.mutationOptions({
      onSuccess: ({ orgId }) => window.location.assign(workspaceAddress(orgId)),
    }),
  );

  return { join, joinNow: () => join.mutate({ token }) };
};

/** Signed in already: one click joins, unless the invitation is for somebody else. */
const JoinAs = ({
  person,
  invitation,
  token,
}: {
  person: PersonalIdentity;
  invitation: Invitation;
  token: string;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'auth' });
  const { join, joinNow } = useJoin(token);
  const signOut = useSignOut(() => window.location.reload());
  const invited = person.email.toLowerCase() === invitation.email.toLowerCase();

  return (
    <AuthenticationLayout>
      <InvitationHeading {...invitation} />
      {invited ? (
        <Button size="lg" disabled={join.isPending || join.isSuccess} onClick={joinNow}>
          {join.isPending && <Spinner size="sm" />}
          {t('invite-accept-as', 'Join as {{email}}', { email: person.email })}
        </Button>
      ) : (
        <p className="text-sm leading-relaxed">
          {t(
            'different-account',
            'You are signed in as {{current}}. Continue as {{invited}} to join.',
            { current: person.email, invited: invitation.email },
          )}
        </p>
      )}
      <Button
        variant={invited ? 'outline' : 'default'}
        size="lg"
        disabled={signOut.isPending}
        onClick={() => signOut.mutate()}
      >
        {t('switch-account', 'Use another account')}
      </Button>
      <ErrorLine error={join.error} />
    </AuthenticationLayout>
  );
};

/** Signed out: prove the invited email, or bring it from another service, and join at once. */
const SignInToJoin = ({
  setup,
  invitation,
  token,
}: {
  setup: SetupStatus;
  invitation: Invitation;
  token: string;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'auth' });
  const { join, joinNow } = useJoin(token);
  const steps = useSignInSteps(joinNow);
  const code = useEmailCode(steps.toCode);
  const redirects = setup.signIn.methods.filter(({ kind }) => kind === 'redirect');

  if (join.isPending || join.isSuccess) {
    return (
      <AuthenticationLayout>
        <Spinner area="lg" />
      </AuthenticationLayout>
    );
  }

  return (
    <AuthenticationLayout>
      <LaterSteps steps={steps}>
        <InvitationHeading {...invitation} />
        <div className="grid gap-5">
          {redirects.length > 0 && (
            <>
              <div className="grid gap-2.5">
                <MethodButtons methods={redirects} onLogin={() => undefined} />
              </div>
              <OrDivider />
            </>
          )}
          <form
            className="grid gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              code.mutate({ email: invitation.email });
            }}
          >
            <SubmitButton pending={code.isPending}>
              {t('invite-continue', 'Continue as {{email}}', { email: invitation.email })}
            </SubmitButton>
            <p className="text-xs text-muted-foreground">
              {t('invite-code-hint', "We'll email you a code to check that it's you.")}
            </p>
          </form>
          <ErrorLine error={code.error ?? steps.arrivalError ?? join.error} />
        </div>
      </LaterSteps>
    </AuthenticationLayout>
  );
};

/** One organisation's own members: choose a password and come in. */
const SetPasswordToJoin = ({ invitation, token }: { invitation: Invitation; token: string }) => {
  const { t } = useTranslation('common', { keyPrefix: 'auth' });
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
  const { t } = useTranslation('common', { keyPrefix: 'auth' });
  const [token] = useQueryState('token', parseAsString.withDefault(''));
  const setup = useSetupStatus(true);
  const multiOrg = Boolean(setup.data?.multiOrg);
  const me = useQuery(orpc.personal.get.queryOptions({ retry: false, enabled: multiOrg }));
  const info = useQuery(orpc.auth.invitation.queryOptions({ input: { token }, retry: false }));

  if (setup.isError) return <AuthShell title={setup.error.message} />;

  if (info.isPending || setup.isPending || (multiOrg && me.isPending)) {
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

  if (me.data) return <JoinAs person={me.data} invitation={info.data} token={token} />;

  return multiOrg ? (
    <SignInToJoin setup={setup.data} invitation={info.data} token={token} />
  ) : (
    <SetPasswordToJoin invitation={info.data} token={token} />
  );
};
