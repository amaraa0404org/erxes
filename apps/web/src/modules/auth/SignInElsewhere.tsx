import { useQueryState } from 'nuqs';
import { Button } from 'erxes-ui';
import { FullScreenSpinner, LoadPage } from '~/components/FullScreen';
import { nextPage } from '~/lib/nextPage';
import { AuthHeading } from './components/AuthParts';
import { AuthenticationLayout } from './components/AuthenticationLayout';
import { LoginMethodForm } from './MethodButtons';
import { ProblemLine } from './ProblemLine';
import { useSignInProviders } from './session';
import { destination, useSignInSteps } from './signInFlow';
import { LaterSteps } from './SignInSteps';
import { useAuthWords } from './useAuthWords';

/** The way to the sign-in server and back to where the person was going. */
const useAddress = (start: string) => {
  const { i18n } = useAuthWords();

  return `${start}?${new URLSearchParams({ next: destination(), lang: i18n.language }).toString()}`;
};

/** People sign in at a server of its own: off to it, to come back to this very page. */
export const SignInElsewhere = ({ start }: { start: string }) => (
  <LoadPage href={useAddress(start)} />
);

/** They came back not signed in: what went wrong, and once more when they say so. */
const TryAgain = ({ start, problem }: { start: string; problem: string }) => {
  const { t } = useAuthWords();
  const address = useAddress(start);

  return (
    <AuthenticationLayout>
      <AuthHeading title={t('account-title')} />
      <ProblemLine>{problem}</ProblemLine>
      <Button size="xl" onClick={() => window.location.assign(address)}>
        {t('try-again', 'Try again')}
      </Button>
    </AuthenticationLayout>
  );
};

/** The login a workspace's plugin checks, picked on the sign-in server: only erxes can ask it. */
const PluginSignIn = ({ start, plugin }: { start: string; plugin: string }) => {
  const providers = useSignInProviders();
  const steps = useSignInSteps();
  const address = useAddress(start);
  const provider = providers.data?.providers.find((one) => one.plugin === plugin);

  if (providers.isPending) return <FullScreenSpinner />;

  if (!provider) return <LoadPage href={address} />;

  return (
    <AuthenticationLayout>
      <LaterSteps steps={steps}>
        <LoginMethodForm
          method={{ kind: 'plugin', id: plugin, label: provider.label, loginLabel: null }}
          steps={steps}
          onBack={() => window.location.assign(address)}
        />
      </LaterSteps>
    </AuthenticationLayout>
  );
};

/** erxes's own sign-in page while people sign in elsewhere: what is still asked here, or on. */
export const SignInHandover = ({ start }: { start: string }) => {
  const [problem] = useQueryState('problem');
  const [plugin] = useQueryState('provider');

  if (problem) return <TryAgain start={start} problem={problem} />;

  if (plugin && nextPage()) return <PluginSignIn start={start} plugin={plugin} />;

  return <SignInElsewhere start={start} />;
};
