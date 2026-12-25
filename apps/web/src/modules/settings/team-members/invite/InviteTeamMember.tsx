import { IconPlus, IconSend } from '@tabler/icons-react';
import { NewPassword } from '@erxes/core-contract';
import { Button, Dialog, Input, Label, Spinner } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EmailChipsField } from '~/modules/invite/EmailChipsField';
import { useEmailChips } from '~/modules/invite/useEmailChips';
import { useInviteEmails } from '~/modules/invite/useInviteEmails';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { useInviteRoles } from '../../roles/useRoles';
import { MemberRoleField } from './MemberRoleField';

/** A first password an admin gives, for a server whose emails don't arrive. */
const PasswordField = ({
  value,
  error,
  onChange,
}: {
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'invite' });
  const id = useId();

  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{t('password')}</Label>
      <Input
        id={id}
        type="password"
        autoComplete="new-password"
        value={value}
        aria-invalid={error !== undefined}
        aria-describedby={`${id}-hint`}
        onChange={(event) => onChange(event.target.value)}
      />
      <p
        id={`${id}-hint`}
        className={error ? 'text-xs text-destructive-text' : 'text-xs text-muted-foreground'}
      >
        {error ?? t('password-hint')}
      </p>
    </div>
  );
};

/** Mounted while the dialog is open, so closing it drops what was typed. */
const InviteForm = ({ onDone }: { onDone: () => void }) => {
  const { t } = useTranslation('common', { keyPrefix: 'invite' });
  const chips = useEmailChips();
  const invite = useInviteEmails(chips, onDone);
  const { defaultRole } = useInviteRoles();
  const [picked, setPicked] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string>();
  // People with accounts of their own sign in with those.
  const givesPasswords = !useWorkspaces()?.personal;
  const role = picked ?? defaultRole;

  const send = () => {
    const emails = chips.collect();

    const problem = password
      ? NewPassword.safeParse(password).error?.issues[0]?.message
      : undefined;

    setPasswordError(problem);

    if (!emails?.length || problem) return;

    invite.mutate({ emails, role, ...(password ? { password } : {}) });
  };

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <div className="grid gap-1.5">
        <EmailChipsField chips={chips} label={t('emails')} />
        <p className="text-xs text-muted-foreground">{t('several')}</p>
      </div>
      <MemberRoleField role={role} onChange={setPicked} />
      {givesPasswords && (
        <PasswordField
          value={password}
          error={passwordError}
          onChange={(value) => {
            setPassword(value);
            setPasswordError(undefined);
          }}
        />
      )}
      <Button type="submit" disabled={!role || chips.empty || invite.isPending}>
        {invite.isPending ? <Spinner size="sm" /> : <IconSend />}
        {t('send')}
      </Button>
    </form>
  );
};

export function InviteTeamMember() {
  const [isOpen, setIsOpen] = useState(false);
  const { t } = useTranslation('settings', { keyPrefix: 'team-member' });

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <Dialog.Trigger render={<Button />}>
        <IconPlus />
        {t('invite-team-members')}
      </Dialog.Trigger>
      <Dialog.Content className="max-w-md">
        <Dialog.HeaderCombined title={t('invite-team-members')} description={t('invite-hint')} />
        {isOpen && <InviteForm onDone={() => setIsOpen(false)} />}
      </Dialog.Content>
    </Dialog>
  );
}
