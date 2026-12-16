import { orpc } from '@erxes/core-contract/client';
import { useMutation } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import { AuthField, AuthForm, AuthShell, BackToSignIn, ErrorLine } from './components/AuthParts';

export const RegisterPage = () => {
  const { t } = useTranslation('common', { keyPrefix: 'auth' });
  const [email, setEmail] = useState('');
  const [fullName, setName] = useState('');
  const [password, setPassword] = useState('');

  const create = useMutation(
    orpc.personal.register.mutationOptions({
      onSuccess: () => window.location.assign(paths.personal.workspaces),
    }),
  );

  return (
    <AuthShell
      title={t('register', 'Create account')}
      subtitle={t(
        'register-description',
        'Start with your profile. Join or create a workspace when you’re ready.',
      )}
    >
      <AuthForm
        className="grid gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate({ email, password, fullName });
        }}
      >
        <AuthField
          label={t('full-name', 'Full name')}
          value={fullName}
          onChange={setName}
          autoComplete="name"
        />
        <AuthField
          label={t('email', 'Email')}
          type="email"
          autoComplete="email"
          value={email}
          onChange={setEmail}
        />
        <AuthField
          label={t('password', 'Password')}
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={setPassword}
          hint={t(
            'password-rule',
            'At least 8 characters with a capital letter, a lower-case letter and a number.',
          )}
        />
        <ErrorLine error={create.error} />
        <Button
          type="submit"
          disabled={create.isPending || !email || !fullName.trim() || !password}
        >
          {t('register', 'Create account')}
        </Button>
      </AuthForm>
      <BackToSignIn />
    </AuthShell>
  );
};
