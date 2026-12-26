import type { SignInMethod } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { useMutation } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { type ReactNode, type SubmitEvent, useState } from 'react';
import { useAuthWords } from '~/modules/auth/useAuthWords';
import { pageOrganization } from '~/modules/workspaces/workspaces';
import {
  AuthField,
  AuthForm,
  AuthHeading,
  ErrorLine,
  SubmitButton,
  TextButton,
} from './components/AuthParts';
import { useSignedIn, useSignInProviders } from './session';
import { leaveToSignIn, methodAddress, type SignInSteps } from './signInFlow';

/** A way in with a login and password another system keeps: the server's own, or a plugin's. */
export type LoginMethod =
  | { kind: 'method'; id: string; label: string; loginLabel: string | null }
  | { kind: 'plugin'; id: string; label: string; loginLabel: null };

/** A way in that has a page of its own. */
export interface MethodLink {
  label: string;
  url: string;
}

const MethodButton = ({
  icon,
  onClick,
  children,
}: {
  icon?: string | null;
  onClick: () => void;
  children: ReactNode;
}) => (
  <Button type="button" variant="outline" size="xl" className="w-full" onClick={onClick}>
    {icon && <img src={icon} alt="" className="size-4" />}
    {children}
  </Button>
);

/** Every way in besides email, a button each; nothing when the server has none. */
export const MethodButtons = ({
  methods,
  links = [],
  onLogin,
}: {
  methods: SignInMethod[];
  links?: MethodLink[];
  onLogin: (method: LoginMethod) => void;
}) => {
  const { t } = useAuthWords();
  const { data } = useSignInProviders();

  return (
    <>
      {methods.map(({ id, kind, label, icon, loginLabel }) => (
        <MethodButton
          key={id}
          icon={icon}
          onClick={() =>
            kind === 'redirect'
              ? leaveToSignIn(methodAddress(id))
              : onLogin({ kind: 'method', id, label, loginLabel })
          }
        >
          {t('continue-with', 'Continue with {{label}}', { label })}
        </MethodButton>
      ))}
      {links.map(({ label, url }) => (
        <MethodButton key={url} onClick={() => window.location.assign(url)}>
          {t('continue-with', 'Continue with {{label}}', { label })}
        </MethodButton>
      ))}
      {data?.providers.map(({ plugin, label }) => (
        <MethodButton
          key={plugin}
          onClick={() => onLogin({ kind: 'plugin', id: plugin, label, loginLabel: null })}
        >
          {t('continue-with', 'Continue with {{label}}', { label })}
        </MethodButton>
      ))}
    </>
  );
};

/** The call that checks this method's login and password, and where its answer leads. */
const useLogin = (method: LoginMethod, steps: SignInSteps) => {
  const signedIn = useSignedIn();

  const byMethod = useMutation(
    orpc.auth.signInWithMethod.mutationOptions({
      onSuccess: (answer) => {
        if ('user' in answer) signedIn(answer);
        else steps.follow(answer);
      },
    }),
  );

  const byPlugin = useMutation(
    orpc.auth.signInWithProvider.mutationOptions({
      onSuccess: (answer) => ('user' in answer ? signedIn(answer) : steps.follow(answer)),
    }),
  );

  return {
    pending: byMethod.isPending || byPlugin.isPending,
    error: byMethod.error ?? byPlugin.error,
    send: (login: string, password: string) =>
      method.kind === 'method'
        ? byMethod.mutate({ method: method.id, login, password })
        : byPlugin.mutate({ plugin: method.id, login, password, ...pageOrganization() }),
  };
};

/** The login and password of the person's account in that other system. */
export const LoginMethodForm = ({
  method,
  steps,
  onBack,
}: {
  method: LoginMethod;
  steps: SignInSteps;
  onBack: () => void;
}) => {
  const { t } = useAuthWords();
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const { pending, error, send } = useLogin(method, steps);

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    setSubmitted(true);

    if (login.trim() && password) send(login.trim(), password);
  };

  return (
    <>
      <AuthHeading title={t('sign-in-with', 'Sign in with {{label}}', { label: method.label })} />
      <AuthForm onSubmit={submit} className="grid gap-5">
        <AuthField
          label={method.loginLabel ?? t('provider-login', 'Username or email')}
          value={login}
          autoComplete="username"
          onChange={setLogin}
          error={submitted && !login.trim() && t('provider-login-required', 'Enter your username')}
        />
        <AuthField
          label={t('password')}
          type="password"
          value={password}
          autoComplete="current-password"
          onChange={setPassword}
          error={submitted && !password && t('enter-your-password')}
        />
        <ErrorLine error={error} />
        <SubmitButton pending={pending}>{t('sign-in')}</SubmitButton>
      </AuthForm>
      <TextButton onClick={onBack}>{t('back', 'Back')}</TextButton>
    </>
  );
};
