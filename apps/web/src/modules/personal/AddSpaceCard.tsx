import type { PersonalIdentity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { IconLink, IconPlus } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, Input, Label, Spinner } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorLine } from '~/modules/auth/components/AuthParts';
import { LinkForm } from '~/modules/workspaces/ManageWorkspacesDialog';
import { workspaceAddress } from '~/modules/workspaces/workspaces';
import { ProfileCard } from './ProfileSection';

/** Names a new organization and opens it once it exists. */
const CreateSpace = ({ onCancel }: { onCancel: () => void }) => {
  const { t } = useTranslation('personal');
  const id = useId();
  const [name, setName] = useState('');

  const create = useMutation(
    orpc.personal.create.mutationOptions({
      onSuccess: ({ orgId }) => window.location.assign(workspaceAddress(orgId)),
    }),
  );

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        create.mutate({ name });
      }}
    >
      <div className="grid gap-1.5">
        <Label htmlFor={id}>{t('spaceName')}</Label>
        <Input
          id={id}
          value={name}
          onChange={(event) => setName(event.target.value)}
          autoComplete="organization"
          required
        />
      </div>
      <ErrorLine error={create.error} />
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={create.isPending}>
          {t('cancel')}
        </Button>
        <Button type="submit" disabled={!name.trim() || create.isPending}>
          {create.isPending && <Spinner size="sm" />}
          {t('create')}
        </Button>
      </div>
    </form>
  );
};

/** Creating a workspace or linking one the person already has a member in. */
export const AddSpaceCard = ({
  person,
  onLinked,
}: {
  person: PersonalIdentity;
  onLinked: () => void;
}) => {
  const { t } = useTranslation('personal');
  const [mode, setMode] = useState<'create' | 'link' | ''>('');
  const toggle = (next: 'create' | 'link') => setMode(mode === next ? '' : next);

  return (
    <ProfileCard
      icon={IconPlus}
      title={t('addSpace')}
      description={t('inviteHelp', { email: person.email })}
      actions={
        <>
          {person.canCreate && (
            <Button
              size="sm"
              variant={mode === 'create' ? 'secondary' : 'default'}
              aria-expanded={mode === 'create'}
              onClick={() => toggle('create')}
            >
              <IconPlus />
              {t('create')}
            </Button>
          )}
          <Button
            size="sm"
            variant={mode === 'link' ? 'secondary' : 'outline'}
            aria-expanded={mode === 'link'}
            onClick={() => toggle('link')}
          >
            <IconLink />
            {t('link')}
          </Button>
        </>
      }
    >
      {mode && (
        <div className="rounded-lg border border-border/70 bg-muted/25 p-4">
          {mode === 'create' ? (
            <CreateSpace onCancel={() => setMode('')} />
          ) : (
            <LinkForm
              onLinked={() => {
                setMode('');
                onLinked();
              }}
            />
          )}
        </div>
      )}
    </ProfileCard>
  );
};
