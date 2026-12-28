import { Button } from 'erxes-ui';
import { OrDivider } from './components/AuthParts';
import { MethodButtons } from './MethodButtons';
import { PasswordSignIn } from './PasswordSignIn';
import { type SetupStatus, useSignInProviders } from './session';
import { SignInFrame } from './SignInFrame';
import { useAuthWords } from './useAuthWords';
import { useStartAddress } from './useStartAddress';

const AccountButton = ({ start }: { start: string }) => {
  const { t } = useAuthWords();
  const address = useStartAddress(start);

  return (
    <Button
      type="button"
      variant="outline"
      size="xl"
      className="w-full"
      onClick={() => window.location.assign(address)}
    >
      {t('erxes-account', 'Continue with my erxes account')}
    </Button>
  );
};

/**
 * The sign-in page of a workspace whose members have passwords of their own: those first, then a
 * code by email, the person's erxes account and what else the server or the workspace offers.
 */
export const WorkspaceSignIn = ({ setup, name }: { setup: SetupStatus; name: string }) => {
  const { signIn, signInPage } = setup;
  const providers = useSignInProviders().data?.providers ?? [];

  return (
    <SignInFrame title={name}>
      {(steps, onLogin) => (
        <div className="grid gap-5">
          <PasswordSignIn steps={steps} signIn={signIn} ofWorkspace />
          {(signInPage !== null || signIn.methods.length + providers.length > 0) && <OrDivider />}
          <div className="grid gap-2.5">
            {signInPage && <AccountButton start={signInPage} />}
            <MethodButtons methods={signIn.methods} onLogin={onLogin} />
          </div>
        </div>
      )}
    </SignInFrame>
  );
};
