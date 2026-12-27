import type { PersonalIdentity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { useMutation } from '@tanstack/react-query';
import { Badge, Button, Spinner } from 'erxes-ui';
import { type SubmitEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AuthField, ErrorLine } from '~/modules/auth/components/AuthParts';
import { WorkspaceBadge } from '../WorkspaceBadge';

/** A workspace where the person's member has its own two-factor sign-in. */
export type LockedWorkspace = PersonalIdentity['locked'][number];

const SIX_DIGITS = /^\d{6}$/;

const LockedRow = ({
  workspace,
  onUnlocked,
}: {
  workspace: LockedWorkspace;
  onUnlocked: (orgId: string) => void;
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'add' });
  const { t: deletion } = useTranslation('workspace', { keyPrefix: 'delete' });
  const { t: auth } = useTranslation('auth');
  const [code, setCode] = useState('');

  const unlock = useMutation(
    orpc.personal.unlock.mutationOptions({ onSuccess: ({ orgId }) => onUnlocked(orgId) }),
  );

  const submit = (event: SubmitEvent) => {
    event.preventDefault();

    const given = code.trim();

    if (!given) return;

    unlock.mutate({
      ticket: workspace.ticket,
      ...(SIX_DIGITS.test(given) ? { code: given } : { recoveryCode: given }),
    });
  };

  return (
    <li className="grid gap-3 p-4">
      <div className="flex items-center gap-3">
        <WorkspaceBadge name={workspace.name} size="xl" />
        <span className="truncate text-sm font-semibold">{workspace.name}</span>
        {workspace.deleted && (
          <Badge variant="muted" size="sm">
            {deletion('deleted')}
          </Badge>
        )}
      </div>
      <form className="grid gap-3" onSubmit={submit} noValidate>
        <AuthField
          label={t('unlock-code')}
          value={code}
          onChange={setCode}
          code
          autoComplete="one-time-code"
          hint={t('unlock-hint')}
        />
        <ErrorLine error={unlock.error} />
        <Button type="submit" variant="outline" disabled={!code.trim() || unlock.isPending}>
          {unlock.isPending && <Spinner size="sm" />}
          {workspace.deleted ? auth('continue') : t('unlock')}
        </Button>
      </form>
    </li>
  );
};

/** Workspaces to open once with a code from that member's authenticator app. */
export const LockedWorkspaces = ({
  workspaces,
  onUnlocked,
}: {
  workspaces: LockedWorkspace[];
  onUnlocked: (orgId: string) => void;
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'add' });

  return (
    <section className="grid gap-2">
      <h2 className="text-sm font-medium">{t('locked')}</h2>
      <ul className="divide-y rounded-lg border">
        {workspaces.map((workspace) => (
          <LockedRow key={workspace.orgId} workspace={workspace} onUnlocked={onUnlocked} />
        ))}
      </ul>
    </section>
  );
};
