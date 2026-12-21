import type { PersonalIdentity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import {
  type Icon,
  IconCheck,
  IconCpu,
  IconKey,
  IconLock,
  IconPlug,
  IconPlugConnected,
  IconUnlink,
} from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, cn, useConfirm, useToast } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { QueryState } from '~/components/QueryState';
import { paths } from '~/lib/paths';
import { ErrorLine } from '~/modules/auth/components/AuthParts';
import { logoUrlOf } from '~/modules/settings/integrations/logos';
import { ConnectForm } from './ConnectForm';
import { ModelPicker } from './ModelPicker';
import { ProfileCard, ProfileSection } from './ProfileSection';
import { GoogleConnectButton, GoogleOAuthBanner, Resources } from './Resources';

type Vault = Awaited<ReturnType<typeof orpc.personal.vault.call>>;

type Provider = Vault['providers'][number];

/** The provider's logo, or a plug for an MCP server and its initial for the rest. */
const ProviderMark = ({ provider }: { provider: Provider }) => {
  const url = logoUrlOf(provider.key);

  return (
    <span
      className={cn(
        'flex size-10 shrink-0 items-center justify-center rounded-lg border border-border/80 shadow-2xs',
        url ? 'bg-white' : 'bg-muted/70',
      )}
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

/** One saved connection: its credential label, inspectable resources (non-AI), and disconnect. */
const SavedConnection = ({
  row,
  providerName,
  ai,
  onGone,
}: {
  row: Vault['connections'][number];
  providerName: string;
  ai: boolean;
  onGone: () => void;
}) => {
  const { t } = useTranslation('personal');
  const { confirm } = useConfirm();
  const { toast } = useToast();
  const label = ai && row.name === providerName ? t('keyConnected') : row.name;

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
    <div className="grid gap-2.5 rounded-lg border border-border/70 bg-muted/35 px-3.5 py-2.5">
      <div className="flex items-center gap-2.5 text-sm">
        {ai ? (
          <IconKey aria-hidden className="size-4 shrink-0 text-success-text" />
        ) : (
          <IconPlugConnected aria-hidden className="size-4 shrink-0 text-success-text" />
        )}
        <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{label}</span>
        <Button variant="ghost" size="sm" tone="muted" disabled={remove.isPending} onClick={ask}>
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
  const isConnected = rows.length > 0;

  const done = () => {
    setConnecting(false);
    onChanged();
  };

  return (
    <section
      className={cn(
        'grid gap-3.5 p-4 transition-colors sm:px-5',
        isConnected && 'bg-primary/[0.025] dark:bg-primary/[0.04]',
      )}
      aria-label={provider.name}
    >
      <div className="flex flex-wrap items-center gap-3">
        <ProviderMark provider={provider} />
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <h3 className="truncate text-sm font-semibold">{provider.name}</h3>
          {isConnected && <Badge variant="success">{t('connected')}</Badge>}
          {selected && (
            <Badge>
              <IconCheck />
              {t('defaultModel')}
            </Badge>
          )}
        </div>
        {provider.key === 'googlesheets' ? (
          <GoogleConnectButton />
        ) : (
          <Button variant="outline" size="sm" onClick={() => setConnecting(!connecting)}>
            {connecting ? t('cancel') : isConnected && ai ? t('replace') : t('connect')}
          </Button>
        )}
      </div>
      {isConnected && (
        <div className="grid gap-3 sm:pl-13">
          {rows.map((row) => (
            <SavedConnection
              key={row.id}
              row={row}
              providerName={provider.name}
              ai={ai}
              onGone={onChanged}
            />
          ))}
          {provider.model && (
            <ModelPicker
              provider={provider.key}
              models={provider.models}
              current={selected ? (person.assistantModel ?? provider.model) : provider.model}
            />
          )}
        </div>
      )}
      {connecting && (
        <div className="sm:pl-13">
          <ConnectForm
            provider={provider.key}
            onDone={done}
            onCancel={() => setConnecting(false)}
          />
        </div>
      )}
    </section>
  );
};

/** Whose these connections are: the person's alone, never a workspace's. */
const Ownership = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');

  return (
    <div className="flex items-start gap-3.5 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3.5 dark:bg-primary/10">
      <span
        aria-hidden
        className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary-text"
      >
        <IconLock className="size-4" />
      </span>
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="text-sm font-semibold">
          {t('ownership', { name: person.fullName || person.email })}
        </p>
        <p className="text-xs leading-relaxed text-muted-foreground">{t('ownershipHelp')}</p>
      </div>
    </div>
  );
};

/** One category card of providers (AI models or external apps & tools). */
const ProviderGroup = ({
  title,
  description,
  icon,
  providers,
  connections,
  person,
  onChanged,
}: {
  title: string;
  description: string;
  icon: Icon;
  providers: Provider[];
  connections: Vault['connections'];
  person: PersonalIdentity;
  onChanged: () => void;
}) => {
  const { t } = useTranslation('personal');

  if (!providers.length) return null;

  const connectedCount = providers.filter((provider) =>
    connections.some((row) => row.key === provider.key),
  ).length;

  return (
    <ProfileCard
      icon={icon}
      title={title}
      description={description}
      badge={
        connectedCount > 0 ? (
          <Badge variant="success">{t('connectedCount', { count: connectedCount })}</Badge>
        ) : undefined
      }
      bodyClassName="p-0"
    >
      <div className="divide-y divide-border/70 border-t border-border/70">
        {providers.map((provider) => (
          <ProviderRow
            key={provider.key}
            provider={provider}
            rows={connections.filter((row) => row.key === provider.key)}
            person={person}
            onChanged={onChanged}
          />
        ))}
      </div>
    </ProfileCard>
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
      <GoogleOAuthBanner />
      <QueryState query={list}>
        {({ providers, connections }) => {
          const aiProviders = providers.filter((provider) => provider.model !== null);
          const toolProviders = providers.filter((provider) => provider.model === null);

          return (
            <>
              <ProviderGroup
                title={t('aiProviders')}
                description={t('aiProvidersHelp')}
                icon={IconCpu}
                providers={aiProviders}
                connections={connections}
                person={person}
                onChanged={refresh}
              />
              <ProviderGroup
                title={t('appsAndTools')}
                description={t('appsAndToolsHelp')}
                icon={IconPlug}
                providers={toolProviders}
                connections={connections}
                person={person}
                onChanged={refresh}
              />
            </>
          );
        }}
      </QueryState>
    </ProfileSection>
  );
};
