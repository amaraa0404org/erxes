import type { PersonalIdentity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { IconKey } from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Spinner, useToast } from 'erxes-ui';
import { type SubmitEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AuthField, ErrorLine, TextButton } from '~/modules/auth/components/AuthParts';
import { isStrongPassword, usePasswordRule } from '~/modules/auth/passwordRule';
import { ProfileCard } from './ProfileSection';

/** How the person shows it is them: the password they have, or a code sent to their email. */
type Proof = 'password' | 'code';

/** Emails the code that stands in for a password they forgot or never had. */
const SendCode = ({ email, onSent }: { email: string; onSent: () => void }) => {
  const { t } = useTranslation('personal');
  const start = useMutation(orpc.personal.start.mutationOptions({ onSuccess: onSent }));

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        type="button"
        variant="outline"
        disabled={start.isPending}
        onClick={() => start.mutate({ email })}
      >
        {start.isPending && <Spinner size="sm" />}
        {t('passwordSendCode', { email })}
      </Button>
      <ErrorLine error={start.error} />
    </div>
  );
};

const PasswordForm = ({
  proof,
  email,
  onSaved,
}: {
  proof: Proof;
  email: string;
  onSaved: () => void;
}) => {
  const { t } = useTranslation('personal');
  const rule = usePasswordRule();
  const [secret, setSecret] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const weak = !isStrongPassword(newPassword);
  const missing = proof === 'code' ? !/^\d{6}$/.test(secret) : !secret;
  const change = useMutation(orpc.personal.password.mutationOptions({ onSuccess: onSaved }));

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    setSubmitted(true);

    if (missing || weak) return;

    change.mutate({
      ...(proof === 'code' ? { code: secret } : { currentPassword: secret }),
      newPassword,
    });
  };

  return (
    <form className="grid gap-4" onSubmit={submit} noValidate>
      <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
        {proof === 'code' ? (
          <AuthField
            label={t('passwordCode', { email })}
            code="digits"
            autoComplete="one-time-code"
            value={secret}
            onChange={(value) => setSecret(value.replace(/\D/g, '').slice(0, 6))}
            error={submitted && missing && t('passwordCodeRequired')}
          />
        ) : (
          <AuthField
            label={t('current')}
            type="password"
            autoComplete="current-password"
            value={secret}
            onChange={setSecret}
            error={submitted && missing && t('currentRequired')}
          />
        )}
        <AuthField
          label={t('new')}
          type="password"
          autoComplete="new-password"
          value={newPassword}
          onChange={setNewPassword}
          hint={rule}
          error={submitted && weak && rule}
        />
      </div>
      <ErrorLine error={change.error} />
      <Button type="submit" className="justify-self-end" disabled={change.isPending}>
        {change.isPending && <Spinner size="sm" />}
        {t('passwordSave')}
      </Button>
    </form>
  );
};

/**
 * The person's password: changed with the one they have, or with a code from their email when
 * they forgot it or never set one.
 */
export const PasswordCard = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');
  const { toast } = useToast();
  const client = useQueryClient();
  const { hasPassword, email } = person;
  const [proof, setProof] = useState<Proof | null>(hasPassword ? 'password' : null);
  const [saves, setSaves] = useState(0);

  const saved = () => {
    toast({ title: t('passwordChanged') });
    setProof('password');
    setSaves(saves + 1);
    void client.invalidateQueries({ queryKey: orpc.personal.key() });
  };

  return (
    <ProfileCard
      icon={IconKey}
      title={hasPassword ? t('changePassword') : t('passwordFirst')}
      description={hasPassword ? t('securityHelp') : t('passwordFirstHelp')}
    >
      <div className="grid gap-4">
        {proof && (
          // A new key once saved, so the fields empty.
          <PasswordForm key={`${proof}-${saves}`} proof={proof} email={email} onSaved={saved} />
        )}
        {proof === 'code' && hasPassword && (
          <TextButton onClick={() => setProof('password')}>{t('passwordUseCurrent')}</TextButton>
        )}
        {proof !== 'code' && <SendCode email={email} onSent={() => setProof('code')} />}
      </div>
    </ProfileCard>
  );
};
