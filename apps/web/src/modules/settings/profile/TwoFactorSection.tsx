import { IconShieldLock } from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Input, PasswordInput, useToast } from 'erxes-ui';
import { type SubmitEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { messageOf, orpc } from '@erxes/core-contract/client';
import { useSession } from '~/modules/auth/session';

const RecoveryCodes = ({ codes }: { codes: string[] }) => {
  const { t } = useTranslation('settings', { keyPrefix: 'profile' });
  const { toast } = useToast();

  const copy = () =>
    navigator.clipboard.writeText(codes.join('\n')).catch((error: unknown) =>
      toast({
        variant: 'destructive',
        title: t('copy-failed', 'Could not copy'),
        description: messageOf(error),
      }),
    );

  return (
    <div className="space-y-2 rounded-md border bg-muted/40 p-3">
      <p className="text-sm font-medium">{t('recovery-title', 'Recovery codes: save them now')}</p>
      <p className="text-xs text-muted-foreground">
        {t(
          'recovery-description',
          "Each works once if you lose your phone. They won't be shown again.",
        )}
      </p>
      <ul className="grid grid-cols-2 gap-1 font-mono text-sm">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <Button size="sm" variant="outline" onClick={() => void copy()}>
        {t('copy-codes', 'Copy')}
      </Button>
    </div>
  );
};

const useTwoFactorError = () => {
  const { t } = useTranslation('settings', { keyPrefix: 'profile' });
  const { toast } = useToast();

  return (error: unknown) =>
    toast({
      variant: 'destructive',
      title: t('two-factor-failed', 'Could not change two-factor sign-in'),
      description: messageOf(error),
    });
};

interface Setup {
  secret: string;
  qr: string;
}

/** Scan the QR code, then confirm with the first code from the app. */
const SetupStep = ({
  account,
  setup,
  onEnabled,
}: {
  account: boolean;
  setup: Setup;
  onEnabled: (codes: string[]) => void;
}) => {
  const { t } = useTranslation('settings', { keyPrefix: 'profile' });
  const client = useQueryClient();
  const onError = useTwoFactorError();
  const [code, setCode] = useState('');

  const enable = useMutation(
    (account ? orpc.personal : orpc.auth).twoFactorEnable.mutationOptions({
      onSuccess: ({ recoveryCodes }) => {
        onEnabled(recoveryCodes);
        void client.invalidateQueries({
          queryKey: account ? orpc.personal.get.key() : orpc.auth.me.key(),
        });
      },
      onError,
    }),
  );

  return (
    <div className="flex flex-wrap items-start gap-4 rounded-md border p-3">
      <img src={setup.qr} alt="" className="size-45 rounded bg-white p-1" />
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-sm">
          {t('scan', 'Scan this with your authenticator app, or type the key:')}
        </p>
        <code className="block break-all rounded bg-muted p-2 text-xs">{setup.secret}</code>
        <div className="flex gap-2">
          <Input
            text="otp"
            autoComplete="one-time-code"
            className="w-32"
            inputMode="numeric"
            maxLength={6}
            placeholder="123456"
            aria-label={t('code', 'Code from the app')}
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
          />
          <Button
            disabled={code.length !== 6 || enable.isPending}
            onClick={() => enable.mutate({ code })}
          >
            {t('two-factor-confirm', 'Turn on')}
          </Button>
        </div>
      </div>
    </div>
  );
};

/** A person's proof: a code from their app, or a recovery code when the phone is lost. */
const factorProof = (secret: string) =>
  /^\d{6}$/.test(secret) ? { code: secret } : { recoveryCode: secret };

/** Turning it off and new codes: a person proves it with their app, a member with a password. */
const FACTOR_CALLS = {
  person: {
    disable: (secret: string) => orpc.personal.twoFactorDisable.call(factorProof(secret)),
    renew: (secret: string) => orpc.personal.twoFactorRecoveryCodes.call(factorProof(secret)),
  },
  member: {
    disable: (password: string) => orpc.auth.twoFactorDisable.call({ password }),
    renew: (password: string) => orpc.auth.twoFactorRecoveryCodes.call({ password }),
  },
};

/** With two-factor on: new recovery codes or turn it off, once the person proves it is them. */
const EnabledActions = ({
  onCodes,
  account,
}: {
  account: boolean;
  onCodes: (codes: string[] | null) => void;
}) => {
  const { t } = useTranslation('settings', { keyPrefix: 'profile' });
  const { toast } = useToast();
  const client = useQueryClient();
  const onError = useTwoFactorError();
  const [secret, setSecret] = useState('');
  const calls = FACTOR_CALLS[account ? 'person' : 'member'];

  const secretLabel = account
    ? t('code-to-confirm', 'App code or recovery code')
    : t('password-to-confirm', 'Your password');

  const disable = useMutation({
    mutationFn: calls.disable,
    onSuccess: () => {
      setSecret('');
      onCodes(null);
      void client.invalidateQueries({
        queryKey: account ? orpc.personal.get.key() : orpc.auth.me.key(),
      });
      toast({ title: t('two-factor-off', 'Two-factor sign-in is off') });
    },
    onError,
  });

  const renew = useMutation({
    mutationFn: calls.renew,
    onSuccess: ({ recoveryCodes }) => {
      setSecret('');
      onCodes(recoveryCodes);
    },
    onError,
  });

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        type={account ? 'text' : 'password'}
        className="w-56"
        autoComplete={account ? 'one-time-code' : 'current-password'}
        placeholder={secretLabel}
        aria-label={secretLabel}
        value={secret}
        onChange={(event) => setSecret(event.target.value)}
      />
      <Button
        variant="outline"
        disabled={!secret.trim() || renew.isPending}
        onClick={() => renew.mutate(secret.trim())}
      >
        {t('new-recovery-codes', 'New recovery codes')}
      </Button>
      <Button
        variant="outline"
        disabled={!secret.trim() || disable.isPending}
        onClick={() => disable.mutate(secret.trim())}
      >
        {t('two-factor-disable', 'Turn off')}
      </Button>
    </div>
  );
};

/** Profile › Two-factor sign-in: set up with an authenticator app, turn off, new recovery codes. */
export const TwoFactorSection = () => {
  const { user } = useSession();

  return <FactorControls enabled={Boolean(user.totpEnabledAt)} />;
};

/** Starts the setup; a person with a password types it first. */
const StartStep = ({
  asksPassword,
  pending,
  onStart,
}: {
  asksPassword: boolean;
  pending: boolean;
  onStart: (password?: string) => void;
}) => {
  const { t } = useTranslation('settings', { keyPrefix: 'profile' });
  const [password, setPassword] = useState('');
  const label = t('password-to-confirm', 'Your password');

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    onStart(password || undefined);
  };

  return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={submit}>
      {asksPassword && (
        <div className="w-56">
          <PasswordInput
            autoComplete="current-password"
            placeholder={label}
            aria-label={label}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>
      )}
      <Button
        type="submit"
        variant="outline"
        pending={pending}
        disabled={asksPassword && !password}
      >
        {t('two-factor-start', 'Set up')}
      </Button>
    </form>
  );
};

/** A member's own second step, or with `account` that of the person's account. */
export const FactorControls = ({
  enabled,
  account,
}: {
  enabled: boolean;
  account?: { hasPassword: boolean };
}) => {
  const { t } = useTranslation('settings', { keyPrefix: 'profile' });
  const onError = useTwoFactorError();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const ofPerson = account !== undefined;

  const start = useMutation({
    mutationFn: async (password?: string) => {
      // The QR encoder loads when setup starts, beside the secret: settings pages don't carry it.
      const [{ secret, uri }, { toDataURL }] = await Promise.all([
        ofPerson
          ? orpc.personal.twoFactorSetup.call({ password })
          : orpc.auth.twoFactorSetup.call({}),
        import('qrcode'),
      ]);

      return { secret, qr: await toDataURL(uri, { margin: 1, width: 180 }) };
    },
    onSuccess: setSetup,
    onError,
  });

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <IconShieldLock className="size-5" />
        <span className="text-sm font-medium">{t('two-factor', 'Two-factor sign-in')}</span>
        {enabled ? (
          <Badge variant="success">{t('on', 'On')}</Badge>
        ) : (
          <Badge variant="secondary">{t('off', 'Off')}</Badge>
        )}
      </div>
      {codes && <RecoveryCodes codes={codes} />}
      {!enabled && !setup && (
        <StartStep
          asksPassword={account?.hasPassword ?? false}
          pending={start.isPending}
          onStart={(password) => start.mutate(password)}
        />
      )}
      {setup && (
        <SetupStep
          account={ofPerson}
          setup={setup}
          onEnabled={(recoveryCodes) => {
            setCodes(recoveryCodes);
            setSetup(null);
          }}
        />
      )}
      {enabled && <EnabledActions account={ofPerson} onCodes={setCodes} />}
    </div>
  );
};
