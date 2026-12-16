import type { PersonalIdentity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { IconBuilding, IconLink, IconPlus, IconSettings, IconUnlink } from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Input, forgetWorkspaceStorage, buttonVariants } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import { ErrorLine } from '~/modules/auth/components/AuthParts';
import { LinkForm } from '~/modules/workspaces/ManageWorkspacesDialog';
import { WorkspaceBadge } from '~/modules/workspaces/WorkspaceBadge';
import { workspaceAddress } from '~/modules/workspaces/workspaces';

const CreateSpace = () => {
  const { t } = useTranslation('personal');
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
      <label className="grid gap-2 text-sm font-medium">
        {t('spaceName')}
        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          autoComplete="organization"
          required
        />
      </label>
      <ErrorLine error={create.error} />
      <Button type="submit" disabled={!name.trim() || create.isPending}>
        {t('create')}
      </Button>
    </form>
  );
};

const Memberships = ({
  person,
  mode,
  show,
  pending,
  remove,
}: {
  person: PersonalIdentity;
  mode: string;
  show: (v: string) => void;
  pending: boolean;
  remove: (v: string) => void;
}) => {
  const { t } = useTranslation('personal');

  return (
    <div className="divide-y rounded-xl border">
      {person.organizations.map(({ orgId, name, role }, index) => (
        <div key={orgId} className="flex flex-wrap items-center gap-2 p-4">
          <a
            href={workspaceAddress(orgId)}
            className="flex min-w-0 flex-1 items-center gap-3 hover:text-primary-text"
          >
            <WorkspaceBadge name={name} size="xl" />
            <span className="grid min-w-0">
              <span className="truncate text-sm font-medium">{name}</span>
              <span className="truncate text-xs text-muted-foreground">
                {role} · {orgId}
              </span>
            </span>
          </a>
          <a
            href={workspaceAddress(orgId, paths.settings.general)}
            aria-label={t('configure', { name })}
            className={buttonVariants({ size: 'icon', variant: 'ghost' })}
          >
            <IconSettings />
          </a>
          {(index > 0 || person.independent) && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('unlink') + ' ' + name}
              onClick={() => show(orgId)}
            >
              <IconUnlink />
            </Button>
          )}
          {mode === orgId && (
            <div className="flex w-full flex-wrap items-center gap-3 border-t pt-3 text-sm">
              {t('confirmUnlink', { name })}
              <Button variant="outline" size="sm" onClick={() => show('')}>
                {t('cancel')}
              </Button>
              <Button size="sm" disabled={pending} onClick={() => remove(orgId)}>
                {t('unlink')}
              </Button>
            </div>
          )}
        </div>
      ))}
      {!person.organizations.length && (
        <div className="space-y-2 p-6 text-center">
          <IconBuilding className="mx-auto size-7 text-muted-foreground" />
          <h2 className="font-medium">{t('empty')}</h2>
          <p className="text-sm text-muted-foreground">{t('emptyHelp')}</p>
        </div>
      )}
    </div>
  );
};

export const Spaces = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');
  const [mode, show] = useState('');
  const client = useQueryClient();

  const refresh = () => {
    show('');
    void client.invalidateQueries({ queryKey: orpc.personal.key() });
  };

  const unlink = useMutation(
    orpc.personal.unlink.mutationOptions({
      onSuccess: (_, input) => {
        forgetWorkspaceStorage(input.organizationId);
        refresh();
      },
    }),
  );

  return (
    <div className="space-y-5">
      <Memberships
        person={person}
        mode={mode}
        show={show}
        pending={unlink.isPending}
        remove={(orgId) => unlink.mutate({ organizationId: orgId })}
      />
      <ErrorLine error={unlink.error} />
      <div className="flex flex-wrap gap-2">
        {person.canCreate && (
          <Button onClick={() => show(mode === 'create' ? '' : 'create')}>
            <IconPlus />
            {t('create')}
          </Button>
        )}
        <Button variant="outline" onClick={() => show(mode === 'link' ? '' : 'link')}>
          <IconLink />
          {t('link')}
        </Button>
      </div>
      {(mode === 'create' || mode === 'link') && (
        <div className="rounded-xl border p-5">
          {mode === 'create' ? <CreateSpace /> : <LinkForm onLinked={refresh} />}
        </div>
      )}
      <p className="text-sm text-muted-foreground">{t('inviteHelp', { email: person.email })}</p>
    </div>
  );
};
