import { orpc } from '@erxes/core-contract/client';
import { useMutation } from '@tanstack/react-query';
import { useToast } from 'erxes-ui';
import { type SubmitEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AuthField,
  AuthForm,
  ErrorLine,
  SubmitButton,
  TextButton,
} from '~/modules/auth/components/AuthParts';
import { isEmail } from '~/modules/auth/emailAddress';
import { ResendCode } from '~/modules/auth/ResendCode';
import { type LockedWorkspace, LockedWorkspaces } from './LockedWorkspaces';
import { useRefreshWorkspaces } from './useRefreshWorkspaces';

/** The person's other email: a code goes there. */
const OtherEmail = ({ onSent }: { onSent: (email: string) => void }) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'add' });
  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const start = useMutation(
    orpc.personal.start.mutationOptions({
      onSuccess: (answer, sent) => {
        if ('ok' in answer) onSent(sent.email);
      },
    }),
  );

  // An email its company signs in for can't be proved with a code: its workspaces stay with it.
  const managed = start.data !== undefined && 'redirect' in start.data;

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    setSubmitted(true);

    if (isEmail(email)) start.mutate({ email: email.trim() });
  };

  return (
    <AuthForm onSubmit={submit} className="grid gap-4">
      <AuthField
        label={t('other-email')}
        type="email"
        autoComplete="off"
        value={email}
        onChange={setEmail}
        hint={t('other-email-hint')}
        error={
          (submitted && !isEmail(email) && t('other-email-invalid')) ||
          (managed && t('other-email-managed'))
        }
      />
      <ErrorLine error={start.error} />
      <SubmitButton pending={start.isPending}>{t('send-code')}</SubmitButton>
    </AuthForm>
  );
};

/** The code from that email; then every workspace it is in opens from this account. */
const OtherEmailCode = ({
  email,
  onBack,
  onClaimed,
}: {
  email: string;
  onBack: () => void;
  onClaimed: (locked: LockedWorkspace[]) => void;
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'add' });
  const { toast } = useToast();
  const refresh = useRefreshWorkspaces();
  const [code, setCode] = useState('');

  const claim = useMutation(
    orpc.personal.claim.mutationOptions({
      onSuccess: ({ added, locked }) => {
        if (added.length) {
          toast({ title: t('added', { names: added.map(({ name }) => name).join(', ') }) });
          refresh();
        }

        onClaimed(locked);
      },
      onError: () => setCode(''),
    }),
  );

  const type = (value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, 6);

    setCode(digits);

    if (digits.length === 6 && !claim.isPending) claim.mutate({ email, code: digits });
  };

  return (
    <div className="grid gap-4">
      <AuthForm
        onSubmit={(event) => {
          event.preventDefault();

          if (code.length === 6) claim.mutate({ email, code });
        }}
        className="grid gap-4"
      >
        <AuthField
          label={t('code-sent', { email })}
          value={code}
          onChange={type}
          code="digits"
          autoComplete="one-time-code"
        />
        <ErrorLine error={claim.error} />
        <SubmitButton pending={claim.isPending}>{t('add-workspaces')}</SubmitButton>
      </AuthForm>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <TextButton onClick={onBack}>{t('another-email')}</TextButton>
        <ResendCode email={email} />
      </div>
    </div>
  );
};

/** Workspaces the person is in under another email: prove that one, and they come along. */
export const ClaimWorkspaces = ({ onDone }: { onDone: () => void }) => {
  const refresh = useRefreshWorkspaces();
  const [email, setEmail] = useState<string | null>(null);
  const [locked, setLocked] = useState<LockedWorkspace[]>([]);

  const finish = (left: LockedWorkspace[]) => {
    setLocked(left);

    if (!left.length) onDone();
  };

  if (locked.length) {
    return (
      <LockedWorkspaces
        workspaces={locked}
        onUnlocked={(orgId) => {
          refresh();
          finish(locked.filter((workspace) => workspace.orgId !== orgId));
        }}
      />
    );
  }

  return email ? (
    <OtherEmailCode email={email} onBack={() => setEmail(null)} onClaimed={finish} />
  ) : (
    <OtherEmail onSent={setEmail} />
  );
};
