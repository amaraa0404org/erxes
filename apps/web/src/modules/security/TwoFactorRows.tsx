import type { AccountSecurity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { IconLifebuoy, IconShieldLock } from '@tabler/icons-react';
import { Badge, Button, CopyText, useConfirm } from 'erxes-ui';
import { useState } from 'react';
import { AuthForm, SubmitButton } from '~/modules/auth/components/AuthParts';
import { CodeField } from '~/modules/auth/components/CodeField';
import { useConfirming, useSecured } from './confirmFirst';
import { ConfirmFirst } from './ConfirmFirst';
import { useProblem, useProblemToast } from './problems';
import { RecoveryCodes } from './RecoveryCodes';
import { SecurityDialog } from './SecurityDialog';
import { SecurityRow } from './SecurityRows';
import { useSecurityWords } from './useSecurityWords';

interface Setup {
  secret: string;
  qr: string;
}

/** The new secret for the person's authenticator app, and the first code from it. */
const SetupForm = ({
  setup,
  onEnabled,
}: {
  setup: Setup;
  onEnabled: (codes: string[]) => void;
}) => {
  const { t } = useSecurityWords();
  const { owner } = useConfirming();
  const problem = useProblem();
  const [code, setCode] = useState('');
  const [refused, setRefused] = useState(0);

  const enable = useSecured((typed: string) => orpc[owner].twoFactorEnable.call({ code: typed }), {
    onDone: ({ recoveryCodes }) => onEnabled(recoveryCodes),
    onError: () => {
      setCode('');
      setRefused((count) => count + 1);
    },
  });

  const send = (typed: string) => {
    if (typed.length === 6 && !enable.isPending) enable.mutate(typed);
  };

  return (
    <div className="grid gap-5">
      <figure className="grid justify-items-center gap-3">
        <img src={setup.qr} alt={t('qr')} className="size-45 rounded-lg bg-white p-1" />
        <figcaption className="grid justify-items-center gap-1 text-sm">
          <span className="font-medium">{t('authenticator')}</span>
          <CopyText value={setup.secret}>
            <code className="text-center text-xs break-all">{setup.secret}</code>
          </CopyText>
        </figcaption>
      </figure>
      <AuthForm
        key={refused}
        className="grid gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          send(code);
        }}
      >
        <CodeField
          labelled
          label={t('app-code')}
          value={code}
          onChange={setCode}
          onComplete={send}
          error={code === '' && enable.error !== null && problem(enable.error)}
        />
        <SubmitButton pending={enable.isPending}>{t('turn-on')}</SubmitButton>
      </AuthForm>
    </div>
  );
};

/** A new secret with the picture an app scans. The encoder loads with it, not with the page. */
const useSetup = (onReady: (setup: Setup) => void) => {
  const { owner } = useConfirming();
  const onError = useProblemToast();

  return useSecured(
    async () => {
      const [{ secret, uri }, { toDataURL }] = await Promise.all([
        orpc[owner].twoFactorSetup.call(),
        import('qrcode'),
      ]);

      return { secret, qr: await toDataURL(uri, { margin: 1, width: 180 }) };
    },
    { onDone: onReady, onError },
  );
};

const TurnOff = () => {
  const { t } = useSecurityWords();
  const { owner } = useConfirming();
  const { confirm } = useConfirm();

  const turnOff = useSecured(() => orpc[owner].twoFactorDisable.call(), {
    onError: useProblemToast(),
  });

  const ask = () =>
    void confirm({
      message: t('turn-off-ask'),
      options: { okLabel: t('turn-off'), variants: { ok: 'destructive' } },
    }).then(() => turnOff.mutate(undefined));

  return (
    <Button variant="outline" pending={turnOff.isPending} onClick={ask}>
      {t('turn-off')}
    </Button>
  );
};

const Renew = ({ onCodes }: { onCodes: (codes: string[]) => void }) => {
  const { t } = useSecurityWords();
  const { owner } = useConfirming();
  const { confirm } = useConfirm();

  const renew = useSecured(() => orpc[owner].twoFactorRecoveryCodes.call(), {
    onDone: ({ recoveryCodes }) => onCodes(recoveryCodes),
    onError: useProblemToast(),
  });

  const ask = () =>
    void confirm({ message: t('renew-ask'), options: { okLabel: t('renew') } }).then(() =>
      renew.mutate(undefined),
    );

  return (
    <Button variant="outline" pending={renew.isPending} onClick={ask}>
      {t('renew')}
    </Button>
  );
};

/** Two-factor sign-in, and once it is on its recovery codes. */
export const TwoFactorRows = ({ security }: { security: AccountSecurity }) => {
  const { t } = useSecurityWords();
  const { owner } = useConfirming();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const start = useSetup(setSetup);
  const { on, recoveryCodes } = security.twoFactor;

  const enabled = (fresh: string[]) => {
    setSetup(null);
    setCodes(fresh);
  };

  return (
    <>
      <SecurityRow
        icon={IconShieldLock}
        title={t('two-factor')}
        state={<Badge variant={on ? 'success' : 'muted'}>{on ? t('on') : t('off')}</Badge>}
        action={
          on ? (
            <TurnOff />
          ) : (
            <Button
              variant="outline"
              pending={start.isPending}
              onClick={() => start.mutate(undefined)}
            >
              {t('set-up')}
            </Button>
          )
        }
      />
      {recoveryCodes !== null && (
        <SecurityRow
          icon={IconLifebuoy}
          title={t('recovery-codes')}
          state={t('codes-left', { count: recoveryCodes })}
          action={<Renew onCodes={setCodes} />}
        />
      )}
      <SecurityDialog title={t('two-factor')} open={setup !== null} onClose={() => setSetup(null)}>
        <ConfirmFirst owner={owner} security={security}>
          {setup && <SetupForm setup={setup} onEnabled={enabled} />}
        </ConfirmFirst>
      </SecurityDialog>
      <SecurityDialog
        keep
        title={t('recovery-codes')}
        open={codes !== null}
        onClose={() => setCodes(null)}
      >
        {codes && <RecoveryCodes codes={codes} onClose={() => setCodes(null)} />}
      </SecurityDialog>
    </>
  );
};
