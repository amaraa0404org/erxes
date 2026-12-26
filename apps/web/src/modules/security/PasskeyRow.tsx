import type { AccountSecurity, Passkey } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { type RegistrationResponseJSON, startRegistration } from '@simplewebauthn/browser';
import { IconFingerprint } from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, useConfirm, useToast } from 'erxes-ui';
import { useState } from 'react';
import { thisDevice } from '~/lib/device';
import { AuthField, SubmitButton } from '~/modules/auth/components/AuthParts';
import { isCancelled, useOnlySecurityKeys, usePasskeysWork } from '~/modules/passkeys/passkeys';
import { useSecured } from './confirmFirst';
import { ConfirmFirst } from './ConfirmFirst';
import { useProblemToast } from './problems';
import { ProblemText } from './ProblemText';
import { SecurityDialog } from './SecurityDialog';
import { SecurityRow } from './SecurityRows';
import { useSecurityWords } from './useSecurityWords';
import { When } from './When';

/** What to call a new passkey: this device, or what the person held to it. */
const useNameOf = () => {
  const { t } = useSecurityWords();

  return ({ authenticatorAttachment, response: { transports } }: RegistrationResponseJSON) => {
    if (authenticatorAttachment !== 'cross-platform') return thisDevice() ?? t('passkey');

    return transports?.includes('hybrid') ? t('phone') : t('security-key');
  };
};

const AddPasskey = () => {
  const { t } = useSecurityWords();
  const { toast } = useToast();
  const nameOf = useNameOf();
  const onError = useProblemToast();
  const onlySecurityKeys = useOnlySecurityKeys();

  const add = useSecured(
    async () => {
      const { challenge, options } = await orpc.personal.passkeySetup.call();
      const answer = await startRegistration({ optionsJSON: options });

      return orpc.personal.addPasskey.call({ challenge, name: nameOf(answer), answer });
    },
    {
      onDone: () => toast({ title: t('passkey-added') }),
      onError: (error) => {
        if (!isCancelled(error)) onError(error);
      },
    },
  );

  return (
    <Button
      variant="outline"
      aria-label={onlySecurityKeys ? t('add-security-key') : t('add-passkey')}
      pending={add.isPending}
      onClick={() => add.mutate(undefined)}
    >
      {onlySecurityKeys ? (
        <>
          <span className="sm:hidden">{t('add')}</span>
          <span className="max-sm:hidden">{t('add-security-key')}</span>
        </>
      ) : (
        t('add')
      )}
    </Button>
  );
};

const RemovePasskey = ({
  passkey: { id, name },
  onRemoved,
}: {
  passkey: Passkey;
  onRemoved: () => void;
}) => {
  const { t } = useSecurityWords();
  const { confirm } = useConfirm();

  const remove = useSecured(() => orpc.personal.removePasskey.call({ id }), {
    onDone: onRemoved,
    onError: useProblemToast(),
  });

  const ask = () =>
    void confirm({
      message: t('remove-ask', { name }),
      options: { okLabel: t('remove'), variants: { ok: 'destructive' } },
    }).then(() => remove.mutate(undefined));

  return (
    <Button variant="outline" size="lg" pending={remove.isPending} onClick={ask}>
      {t('remove')}
    </Button>
  );
};

/** One passkey: its name, when it was last used, and the way to be rid of it. */
const PasskeyForm = ({ passkey, onClose }: { passkey: Passkey; onClose: () => void }) => {
  const { t } = useSecurityWords();
  const client = useQueryClient();
  const [name, setName] = useState(passkey.name);

  const rename = useMutation(
    orpc.personal.renamePasskey.mutationOptions({
      onSuccess: () => {
        void client.invalidateQueries({ queryKey: orpc.personal.key() });
        onClose();
      },
    }),
  );

  return (
    <form
      className="grid gap-5"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();

        if (name.trim()) rename.mutate({ id: passkey.id, name: name.trim() });
      }}
    >
      <AuthField label={t('name')} value={name} onChange={setName} autoComplete="off" />
      <dl className="flex justify-between gap-3 text-sm">
        <dt className="text-muted-foreground">{t('last-used')}</dt>
        <dd>{passkey.lastUsedAt ? <When at={passkey.lastUsedAt} /> : t('never')}</dd>
      </dl>
      <ProblemText error={rename.error} />
      <SubmitButton pending={rename.isPending}>{t('save')}</SubmitButton>
      <RemovePasskey passkey={passkey} onRemoved={onClose} />
    </form>
  );
};

/** The passkeys that sign in to this account, each by its name. */
export const PasskeyRow = ({ security }: { security: AccountSecurity }) => {
  const { t } = useSecurityWords();
  const work = usePasskeysWork();
  const [open, setOpen] = useState<Passkey | null>(null);
  const { passkeys } = security;

  if (!work && !passkeys.length) return null;

  return (
    <>
      <SecurityRow
        icon={IconFingerprint}
        title={t('passkeys')}
        state={
          passkeys.length ? (
            passkeys.map((passkey) => (
              <Button
                key={passkey.id}
                variant="secondary"
                size="sm"
                className="max-w-full"
                onClick={() => setOpen(passkey)}
              >
                <span className="truncate">{passkey.name}</span>
              </Button>
            ))
          ) : (
            <Badge variant="muted">{t('not-set')}</Badge>
          )
        }
        action={work && <AddPasskey />}
      />
      <SecurityDialog title={t('passkey')} open={open !== null} onClose={() => setOpen(null)}>
        <ConfirmFirst owner="personal" security={security}>
          {open && <PasskeyForm passkey={open} onClose={() => setOpen(null)} />}
        </ConfirmFirst>
      </SecurityDialog>
    </>
  );
};
