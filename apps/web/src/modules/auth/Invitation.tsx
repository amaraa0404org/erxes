import type { PersonalIdentity } from '@erxes/core-contract';
import type { orpc } from '@erxes/core-contract/client';
import { Button } from 'erxes-ui';
import { useSetAtom } from 'jotai';
import { useEffect } from 'react';
import { useAuthWords } from '~/modules/auth/useAuthWords';
import { WorkspaceBadge } from '~/modules/workspaces/WorkspaceBadge';
import { AuthHeading, ErrorLine, OrDivider, SubmitButton } from './components/AuthParts';
import { AuthenticationLayout } from './components/AuthenticationLayout';
import { previewNamesState } from './components/previewNames';
import { useEmailCode } from './EmailStep';
import { EmailRow } from './Mailbox';
import { MethodButtons } from './MethodButtons';
import { type SetupStatus, useSignOut } from './session';
import { useSignInSteps } from './signInFlow';
import { LaterSteps } from './SignInSteps';

export type Invitation = Awaited<ReturnType<typeof orpc.auth.invitation.call>>;

/** The workspace someone is invited to, and by whom. */
export const InvitationHeading = ({ organization, inviter, email }: Invitation) => {
  const { t } = useAuthWords();
  const setPreview = useSetAtom(previewNamesState);

  // The picture beside the form shows the workspace they are about to open.
  useEffect(() => {
    setPreview((names) => ({ ...names, workspace: organization }));
  }, [organization, setPreview]);

  return (
    <div className="grid gap-5">
      <WorkspaceBadge name={organization} size="logo" />
      <AuthHeading
        title={t('invite-title', 'Join {{organization}}', { organization })}
        subtitle={inviter && t('invite-subtitle', '{{inviter}} invited you', { inviter })}
      />
      <EmailRow email={email} />
    </div>
  );
};

/** Signed in already: one click joins, unless the invitation is for somebody else. */
export const JoinAs = ({
  person,
  invitation,
  join,
}: {
  person: PersonalIdentity;
  invitation: Invitation;
  join: { pending: boolean; error: Error | null; start: () => void };
}) => {
  const { t } = useAuthWords();

  const signOut = useSignOut(() => window.location.reload());
  const invited = person.email.toLowerCase() === invitation.email.toLowerCase();

  return (
    <AuthenticationLayout>
      <InvitationHeading {...invitation} />
      {invited ? (
        <Button size="xl" pending={join.pending} onClick={join.start}>
          {t('invite-accept', 'Join')}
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
        size="xl"
        pending={signOut.isPending}
        onClick={() => signOut.mutate()}
      >
        {t('switch-account', 'Use another account')}
      </Button>
      <ErrorLine error={join.error} />
    </AuthenticationLayout>
  );
};

/** Signed out: prove the invited email, or bring it from another service, and come back here. */
export const SignInToJoin = ({
  setup,
  invitation,
}: {
  setup: SetupStatus;
  invitation: Invitation;
}) => {
  const { t } = useAuthWords();
  const steps = useSignInSteps();
  const code = useEmailCode(steps.toCode);
  const redirects = setup.signIn.methods.filter(({ kind }) => kind === 'redirect');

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
            <SubmitButton pending={code.isPending}>{t('continue', 'Continue')}</SubmitButton>
          </form>
          <ErrorLine error={code.error} />
        </div>
      </LaterSteps>
    </AuthenticationLayout>
  );
};
