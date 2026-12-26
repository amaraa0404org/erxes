import type { PersonalIdentity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSetAtom } from 'jotai';
import { type SubmitEvent, useState } from 'react';
import { useDebounce } from 'use-debounce';
import { useUsername } from '~/modules/personal/useUsername';
import {
  AuthField,
  AuthForm,
  AuthHeading,
  ErrorLine,
  SubmitButton,
  TextButton,
} from './components/AuthParts';
import { AuthenticationLayout } from './components/AuthenticationLayout';
import { previewNamesState } from './components/previewNames';
import { LegalLine } from './LegalLine';
import { NewPasswordField } from './NewPasswordField';
import { isStrongPassword, usePasswordRule } from './passwordRule';
import { useSignOut } from './session';
import { SignUpProgress } from './SignUpProgress';
import { useAuthWords } from './useAuthWords';

/** A username nobody has for a name, as it is typed. */
const useSuggestedUsername = (name: string) => {
  const [fullName] = useDebounce(name.trim(), 300);

  const suggested = useQuery(
    orpc.personal.suggestUsername.queryOptions({
      input: { fullName },
      enabled: fullName !== '',
      placeholderData: keepPreviousData,
      retry: false,
    }),
  );

  return fullName ? (suggested.data?.username ?? '') : '';
};

/** Right after signing up: the person's name and username, and a password if they want one. */
export const IntroducePage = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useAuthWords();
  const client = useQueryClient();
  // Here again as nobody, on the way to the same page.
  const signOut = useSignOut(() => window.location.reload());
  const rule = usePasswordRule();
  const setPreview = useSetAtom(previewNamesState);
  const [fullName, setFullName] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const suggested = useSuggestedUsername(fullName);
  const wanted = chosen ?? suggested;
  const { username, error: usernameError } = useUsername(wanted, null);
  const [password, setPassword] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const weak = password !== '' && !isStrongPassword(password);

  const introduce = useMutation(
    orpc.personal.introduce.mutationOptions({
      onSuccess: () => client.invalidateQueries({ queryKey: orpc.personal.get.key() }),
    }),
  );

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    setSubmitted(true);

    if (!fullName.trim() || weak || (wanted && usernameError)) return;

    introduce.mutate({
      fullName: fullName.trim(),
      // Sent before one was suggested: the server makes one.
      username: username ?? undefined,
      password: password || undefined,
    });
  };

  return (
    <AuthenticationLayout>
      <SignUpProgress step={1} />
      <AuthHeading title={t('profile-title', 'What should we call you?')} />
      <AuthForm onSubmit={submit} className="grid gap-5">
        <AuthField
          label={t('full-name', 'Full name')}
          autoComplete="name"
          value={fullName}
          onChange={(value) => {
            setFullName(value);
            setPreview((names) => ({ ...names, person: value }));
          }}
          error={submitted && !fullName.trim() && t('full-name-required', 'Enter your name')}
        />
        <AuthField
          label={t('username')}
          autoComplete="off"
          value={wanted}
          onChange={setChosen}
          error={wanted !== '' && usernameError}
        />
        {!person.hasPassword && (
          <NewPasswordField
            label={t('password-optional', 'Password (optional)')}
            value={password}
            onChange={setPassword}
            error={weak && submitted && rule}
          />
        )}
        <ErrorLine error={introduce.error} />
        <SubmitButton pending={introduce.isPending || introduce.isSuccess}>
          {t('continue')}
        </SubmitButton>
        <LegalLine />
      </AuthForm>
      <TextButton disabled={signOut.isPending} onClick={() => signOut.mutate()}>
        {t('switch-account')}
      </TextButton>
    </AuthenticationLayout>
  );
};
