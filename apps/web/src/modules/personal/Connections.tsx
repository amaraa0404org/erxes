import type { PersonalIdentity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { IconCheck, IconLock, IconPlug, IconPlugConnected, IconUnlink } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Badge, Button, useConfirm, useToast } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { QueryState } from '~/components/QueryState';
import { paths } from '~/lib/paths';
import { ErrorLine } from '~/modules/auth/components/AuthParts';
import { logoUrlOf } from '~/modules/settings/integrations/logos';
import { ConnectForm } from './ConnectForm';
import { ModelPicker } from './ModelPicker';
import { ProfileSection } from './ProfileSection';
import { GoogleConnect, Resources } from './Resources';

type Vault = Awaited<ReturnType<typeof orpc.personal.vault.call>>;

type Provider = Vault['providers'][number];

/** The provider's logo, or a plug for an MCP server and its initial for the rest. */
const ProviderMark = ({ provider }: { provider: Provider }) => {
  const url = logoUrlOf(provider.key);

  return (
    <span
      className={
        url
          ? 'flex size-9 shrink-0 items-center justify-center rounded-md border bg-white'
          : 'flex size-9 shrink-0 items-center justify-center rounded-md border bg-muted'
      }
    >
      {url ? (
        <img src={url} alt="" className="size-5 rounded-sm object-contain" />
      ) : provider.key === 'mcp' ? (
        <IconPlug aria-hidden className="size-5 text-muted-foreground" />
      ) : (
        <span aria-hidden className="text-sm font-semibold">
          {provider.name.charAt(0).toUpperCase()}
        </span>
      )}
    </span>
  );
};

/** One saved connection: its name, a way to see what it reaches, and disconnect. */
const SavedConnection = ({
  row,
  ai,
  onGone,
}: {
  row: Vault['connections'][number];
  ai: boolean;
  onGone: () => void;
}) => {
  const { t } = useTranslation('personal');
  const { confirm } = useConfirm();
  const { toast } = useToast();

  const remove = useMutation(
    orpc.personal.disconnect.mutationOptions({
      onSuccess: () => {
        toast({ title: t('disconnected', { name: row.name }) });
        onGone();
      },
    }),
  );

  const ask = () =>
    void confirm({
      message: t('confirmDisconnect', { name: row.name }),
      options: { description: t('confirmDisconnectHelp'), okLabel: t('disconnect') },
    }).then(() => remove.mutate({ id: row.id }));

  return (
    <div className="grid gap-2 rounded-md bg-muted/50 p-3">
      <div className="flex items-center gap-2 text-sm">
        <IconPlugConnected className="size-4 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate">{row.name}</span>
        <Button variant="ghost" size="sm" disabled={remove.isPending} onClick={ask}>
          <IconUnlink />
          {t('disconnect')}
        </Button>
      </div>
      <ErrorLine error={remove.error} />
      {!ai && <Resources id={row.id} />}
    </div>
  );
};

/** A provider: connected or not, the default model's, its connections and its model. */
const ProviderRow = ({
  provider,
  rows,
  person,
  onChanged,
}: {
  provider: Provider;
  rows: Vault['connections'];
  person: PersonalIdentity;
  onChanged: () => void;
}) => {
  const { t } = useTranslation('personal');
  const [connecting, setConnecting] = useState(false);
  const ai = provider.model !== null;
  const selected = person.assistantProvider === provider.key;

  const done = () => {
    setConnecting(false);
    onChanged();
  };

  return (
    <section className="grid gap-3 p-4" aria-label={provider.name}>
      <div className="flex flex-wrap items-center gap-3">
        <ProviderMark provider={provider} />
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium">{provider.name}</h2>
        {rows.length > 0 && <Badge variant="success">{t('connected')}</Badge>}
        {selected && (
          <Badge>
            <IconCheck />
            {t('defaultModel')}
          </Badge>
        )}
        {provider.key !== 'googlesheets' && (
          <Button variant="outline" size="sm" onClick={() => setConnecting(!connecting)}>
            {connecting ? t('cancel') : rows.length && ai ? t('replace') : t('connect')}
          </Button>
        )}
      </div>
      {rows.map((row) => (
        <SavedConnection key={row.id} row={row} ai={ai} onGone={onChanged} />
      ))}
      {rows.length > 0 && provider.model && (
        <ModelPicker
          provider={provider.key}
          models={provider.models}
          current={selected ? (person.assistantModel ?? provider.model) : provider.model}
        />
      )}
      {connecting && <ConnectForm provider={provider.key} onDone={done} />}
    </section>
  );
};

/** Whose these connections are: the person's alone, never a workspace's. */
const Ownership = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');

  return (
    <Alert>
      <IconLock />
      <Alert.Title>{t('ownership', { name: person.fullName || person.email })}</Alert.Title>
      <Alert.Description>{t('ownershipHelp')}</Alert.Description>
    </Alert>
  );
};

/** `/profile/integrations`: the person's own AI providers, GitHub, Google Sheets and MCP servers. */
export const IntegrationsPage = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');
  const client = useQueryClient();
  const list = useQuery(orpc.personal.vault.queryOptions());
  const refresh = () => void client.invalidateQueries({ queryKey: orpc.personal.key() });

  return (
    <ProfileSection
      to={paths.personal.integrations}
      title={t('connections')}
      icon={IconPlug}
      help={t('connectionsHelp')}
    >
      <Ownership person={person} />
      <QueryState query={list}>
        {({ providers, connections }) => (
          <>
            {providers.some(({ key }) => key === 'googlesheets') && <GoogleConnect />}
            <div className="divide-y rounded-lg border bg-background">
              {providers.map((provider) => (
                <ProviderRow
                  key={provider.key}
                  provider={provider}
                  rows={connections.filter((row) => row.key === provider.key)}
                  person={person}
                  onChanged={refresh}
                />
              ))}
            </div>
          </>
        )}
      </QueryState>
    </ProfileSection>
  );
};
