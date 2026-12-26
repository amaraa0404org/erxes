import type { AccountSecurity, TypedWay } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { startAuthentication } from '@simplewebauthn/browser';
import { useMutation } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { type SubmitEvent, useState } from 'react';
import { signInAddress } from '~/lib/nextPage';
import { AuthField, AuthForm, SubmitButton, TextButton } from '~/modules/auth/components/AuthParts';
import { CodeField } from '~/modules/auth/components/CodeField';
import { ResendCode } from '~/modules/auth/ResendCode';
import { useFieldSize } from '~/modules/auth/components/fieldSize';
import { useSignOut } from '~/modules/auth/session';
import { isCancelled, useOnlySecurityKeys, usePasskeysWork } from '~/modules/passkeys/passkeys';
import { UsePasskey } from '~/modules/passkeys/UsePasskey';
import type { Owner } from './confirmFirst';
import { ProblemText } from './ProblemText';
import { useProblem } from './problems';
import { useSecurityWords } from './useSecurityWords';

/** What the person types for each way, and whether it is six digits. */
const FIELDS = {
  app: { label: 'app-code', digits: true },
  code: { label: 'email-code', digits: true },
  password: { label: 'password', digits: false },
  recovery: { label: 'recovery-code', digits: false },
} as const satisfies Record<TypedWay, { label: string; digits: boolean }>;

/** The field of one way. Six digits go off by themselves as the last one lands. */
const WayForm = ({
  owner,
  way,
  onConfirmed,
}: {
  owner: Owner;
  way: TypedWay;
  onConfirmed: () => void;
}) => {
  const { t } = useSecurityWords();
  const problem = useProblem();
  const [value, setValue] = useState('');
  // Counts what was refused: a new form each time, empty and with the cursor in it.
  const [refused, setRefused] = useState(0);
  const { label, digits } = FIELDS[way];

  const confirm = useMutation(
    orpc[owner].confirm.mutationOptions({
      onSuccess: onConfirmed,
      onError: () => {
        setValue('');
        setRefused((count) => count + 1);
      },
      gcTime: 0,
    }),
  );

  const send = (typed: string) => {
    if (typed && !confirm.isPending) confirm.mutate({ way, value: typed });
  };

  const field = {
    label: t(label),
    value,
    onChange: setValue,
    error: value === '' && confirm.error !== null && problem(confirm.error),
  };

  return (
    <AuthForm
      key={refused}
      className="grid gap-5"
      onSubmit={(event: SubmitEvent) => {
        event.preventDefault();
        send(value);
      }}
    >
      {digits ? (
        <CodeField labelled {...field} onComplete={send} />
      ) : (
        <AuthField
          {...field}
          type={way === 'password' ? 'password' : 'text'}
          autoComplete={way === 'password' ? 'current-password' : 'off'}
          code={way === 'recovery'}
        />
      )}
      <SubmitButton pending={confirm.isPending}>{t('confirm')}</SubmitButton>
    </AuthForm>
  );
};

/** As tall as the button of a form beside it. */
const useButtonSize = () => (useFieldSize() === 'xl' ? 'xl' : 'lg');

/** The finger, face or PIN of the person's own device. */
const PasskeyWay = ({ onConfirmed }: { onConfirmed: () => void }) => {
  const { t } = useSecurityWords();
  const size = useButtonSize();

  const confirm = useMutation({
    mutationFn: async () => {
      const { challenge, options } = await orpc.personal.passkeyConfirmStart.call();
      const answer = await startAuthentication({ optionsJSON: options });

      return orpc.personal.confirmWithPasskey.call({ challenge, answer });
    },
    onSuccess: onConfirmed,
  });

  return (
    <>
      <Button size={size} pending={confirm.isPending} onClick={() => confirm.mutate()}>
        <UsePasskey passkey={t('use-passkey')} securityKey={t('use-security-key')} />
      </Button>
      <ProblemText error={isCancelled(confirm.error) ? null : confirm.error} />
    </>
  );
};

/** Nothing can be typed here: a new sign-in shows it is them. */
const SignInAgain = () => {
  const { t } = useSecurityWords();
  const size = useButtonSize();
  const here = `${window.location.pathname}${window.location.search}`;
  const signOut = useSignOut(() => window.location.assign(signInAddress(here)));

  return (
    <Button size={size} pending={signOut.isPending} onClick={() => signOut.mutate()}>
      {t('sign-in-again')}
    </Button>
  );
};

const sendCode = () => orpc.personal.sendConfirmCode.call();

/** Confirms it is them, one way at a time; the others are a press away. */
export const ConfirmForm = ({
  owner,
  security: { email, confirm },
  onConfirmed,
}: {
  owner: Owner;
  security: AccountSecurity;
  onConfirmed: () => void;
}) => {
  const { t } = useSecurityWords();
  const size = useButtonSize();
  const passkeysWork = usePasskeysWork();
  const onlySecurityKeys = useOnlySecurityKeys();
  const ways = confirm.ways.filter((one) => one !== 'passkey' || passkeysWork);
  const [first] = ways;
  const [way, setWay] = useState(first);
  const [sent, setSent] = useState(false);

  const mail = useMutation({
    mutationFn: sendCode,
    onSuccess: () => {
      setSent(true);
      setWay('code');
    },
  });

  if (!way) return <SignInAgain />;

  const waiting = way === 'code' && !sent;
  // The device with the only passkey may be lost.
  const isOnly = ways.every((one) => one === 'passkey');

  return (
    <div className="grid gap-5">
      {email && <p className="truncate text-sm font-medium">{email}</p>}
      {way === 'passkey' && <PasskeyWay onConfirmed={onConfirmed} />}
      {isOnly && <SignInAgain />}
      {waiting && (
        <Button size={size} pending={mail.isPending} onClick={() => mail.mutate()}>
          {t('send-code')}
        </Button>
      )}
      {way !== 'passkey' && !waiting && (
        <WayForm key={way} owner={owner} way={way} onConfirmed={onConfirmed} />
      )}
      <ProblemText error={mail.error} />
      <div className="flex flex-wrap items-start gap-x-6 gap-y-2 empty:hidden">
        {way === 'code' && sent && <ResendCode send={sendCode} />}
        {ways
          .filter((other) => other !== way)
          .map((other) => (
            <TextButton
              key={other}
              disabled={mail.isPending}
              onClick={() => (other === 'code' && !sent ? mail.mutate() : setWay(other))}
            >
              {t(other === 'passkey' && onlySecurityKeys ? 'use-security-key' : `use-${other}`)}
            </TextButton>
          ))}
      </div>
    </div>
  );
};
