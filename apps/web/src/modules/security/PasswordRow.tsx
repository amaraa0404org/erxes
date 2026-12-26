import type { AccountSecurity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { IconKey } from '@tabler/icons-react';
import { Badge, Button, RelativeDateDisplay, useRelativeTime, useToast } from 'erxes-ui';
import { useState } from 'react';
import { SubmitButton } from '~/modules/auth/components/AuthParts';
import { NewPasswordField } from '~/modules/auth/NewPasswordField';
import { isStrongPassword, usePasswordRule } from '~/modules/auth/passwordRule';
import { useConfirmFirst, useConfirming, useSecured } from './confirmFirst';
import { ConfirmFirst } from './ConfirmFirst';
import { ProblemText } from './ProblemText';
import { SecurityDialog } from './SecurityDialog';
import { SecurityRow } from './SecurityRows';
import { useSecurityWords } from './useSecurityWords';

const PasswordForm = ({ email, onSaved }: { email: string | null; onSaved: () => void }) => {
  const { t } = useSecurityWords();
  const { owner } = useConfirming();
  const rule = usePasswordRule();
  const [password, setPassword] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const weak = !isStrongPassword(password);

  const change = useSecured(
    (newPassword: string) => orpc[owner].changePassword.call({ newPassword }),
    { onDone: onSaved },
  );

  return (
    <form
      className="grid gap-5"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setSubmitted(true);

        if (!weak) change.mutate(password);
      }}
    >
      <NewPasswordField
        label={t('new-password')}
        value={password}
        onChange={setPassword}
        error={submitted && weak && rule}
      />
      {/* Tells the browser's password manager whose password this is. */}
      <input type="text" autoComplete="username" value={email ?? ''} readOnly hidden />
      <ProblemText error={change.error} />
      <SubmitButton pending={change.isPending}>{t('save')}</SubmitButton>
    </form>
  );
};

const PasswordState = ({ password }: Pick<AccountSecurity, 'password'>) => {
  const { t } = useSecurityWords();
  const changed = useRelativeTime(password.changedAt);

  if (!password.set) return <Badge variant="muted">{t('not-set')}</Badge>;

  if (!password.changedAt) return <Badge variant="success">{t('on')}</Badge>;

  return (
    <RelativeDateDisplay value={password.changedAt} className="whitespace-normal" render={<span />}>
      {t('changed', { when: changed })}
    </RelativeDateDisplay>
  );
};

export const PasswordRow = ({ security }: { security: AccountSecurity }) => {
  const { t } = useSecurityWords();
  const { toast } = useToast();
  const { owner } = useConfirming();
  const first = useConfirmFirst();
  const [open, setOpen] = useState(false);
  const { set } = security.password;

  return (
    <>
      <SecurityRow
        icon={IconKey}
        title={t('password')}
        state={<PasswordState password={security.password} />}
        action={
          <Button
            variant="outline"
            aria-label={set ? t('change-password') : t('set-password')}
            onClick={() => void first().then(setOpen)}
          >
            {set ? t('change') : t('set')}
          </Button>
        }
      />
      <SecurityDialog
        title={set ? t('change-password') : t('set-password')}
        open={open}
        onClose={() => setOpen(false)}
      >
        <ConfirmFirst owner={owner} security={security}>
          <PasswordForm
            email={security.email}
            onSaved={() => {
              setOpen(false);
              toast({ title: t('password-changed') });
            }}
          />
        </ConfirmFirst>
      </SecurityDialog>
    </>
  );
};
