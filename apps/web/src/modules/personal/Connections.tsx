import type { PersonalIdentity } from '@erxes/core-contract';
import { messageOf, orpc } from '@erxes/core-contract/client';
import { IconLock, IconPlug, IconPlus } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, cn, Spinner, useToast } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { QueryState } from '~/components/QueryState';
import { paths } from '~/lib/paths';
import { ConnectDialog } from './ConnectDialog';
import { ConnectionRow } from './ConnectionRow';
import { GoogleOAuthBanner } from './GoogleOAuthBanner';
import { PROFILE_SURFACE, ProfileSection } from './ProfileSection';
import { type Provider, ProviderMark, type Vault } from './ProviderMark';

/** A person may connect several of these, so they stay on offer once one is. */
const MANY = new Set(['mcp', 'googlesheets']);

/** Google asks for consent on its own page; every other provider takes a key in the dialog. */
const useConnect = (onAsk: (provider: Provider) => void) => {
  const { toast } = useToast();

  const google = useMutation(
    orpc.personal.authorize.mutationOptions({
      onSuccess: ({ url }) => window.location.assign(url),
      onError: (error) => toast({ variant: 'destructive', title: messageOf(error) }),
    }),
  );

  return {
    leaving: google.isPending || google.isSuccess,
    connect: (provider: Provider) =>
      provider.key === 'googlesheets' ? google.mutate() : onAsk(provider),
  };
};

/** A provider on offer: the whole tile connects it. */
const ProviderTile = ({
  provider,
  onAsk,
}: {
  provider: Provider;
  onAsk: (provider: Provider) => void;
}) => {
  const { t } = useTranslation('personal');
  const { connect, leaving } = useConnect(onAsk);

  return (
    <li>
      <button
        type="button"
        disabled={leaving}
        aria-label={t('connectName', { name: provider.name })}
        onClick={() => connect(provider)}
        className={cn(
          PROFILE_SURFACE,
          'group flex w-full cursor-pointer items-center gap-3 p-3.5 text-left transition outline-none hover:-translate-y-0.5 hover:border-primary/45 hover:shadow-md focus-visible:shadow-focus motion-reduce:transform-none',
        )}
      >
        <ProviderMark provider={provider} />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{provider.name}</span>
        <span
          aria-hidden
          className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground transition-colors group-hover:bg-primary group-hover:text-primary-foreground"
        >
          {leaving ? <Spinner size="sm" /> : <IconPlus className="size-4" />}
        </span>
      </button>
    </li>
  );
};

/** The AI providers, or the apps: the connected ones first, then the rest as tiles. */
const ProviderGroup = ({
  title,
  providers,
  connections,
  person,
  onAsk,
  onChanged,
}: {
  title: string;
  providers: Provider[];
  connections: Vault['connections'];
  person: PersonalIdentity;
  onAsk: (provider: Provider) => void;
  onChanged: () => void;
}) => {
  const connected = providers.flatMap((provider) =>
    connections
      .filter(({ key }) => key === provider.key)
      .map((connection) => ({ provider, connection })),
  );

  const offered = providers.filter(
    ({ key }) => MANY.has(key) || !connections.some((connection) => connection.key === key),
  );

  return (
    <section className="grid gap-3">
      <h2 className="text-base font-semibold tracking-tight">{title}</h2>
      {connected.length > 0 && (
        <ul className={cn(PROFILE_SURFACE, 'divide-y divide-border/70')}>
          {connected.map(({ provider, connection }) => (
            <ConnectionRow
              key={connection.id}
              connection={connection}
              provider={provider}
              person={person}
              onReplace={() => onAsk(provider)}
              onChanged={onChanged}
            />
          ))}
        </ul>
      )}
      {offered.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {offered.map((provider) => (
            <ProviderTile key={provider.key} provider={provider} onAsk={onAsk} />
          ))}
        </ul>
      )}
    </section>
  );
};

/** Whose these connections are: the person's alone, never a workspace's. */
const OnlyYou = () => {
  const { t } = useTranslation('personal');

  return (
    <Badge variant="secondary">
      <IconLock />
      {t('onlyYou')}
    </Badge>
  );
};

/** `/profile/integrations`: the person's own AI providers, GitHub, Google Sheets and MCP servers. */
export const IntegrationsPage = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');
  const client = useQueryClient();
  const list = useQuery(orpc.personal.vault.queryOptions());
  const [asked, setAsked] = useState<Provider | null>(null);
  const refresh = () => void client.invalidateQueries({ queryKey: orpc.personal.key() });

  return (
    <ProfileSection
      to={paths.personal.integrations}
      title={t('connections')}
      icon={IconPlug}
      headerActions={<OnlyYou />}
    >
      <GoogleOAuthBanner />
      <QueryState query={list}>
        {({ providers, connections }) => {
          const shared = { connections, person, onAsk: setAsked, onChanged: refresh };

          return (
            <div className="grid gap-8">
              <ProviderGroup
                title={t('aiProviders')}
                providers={providers.filter(({ model }) => model !== null)}
                {...shared}
              />
              <ProviderGroup
                title={t('appsAndTools')}
                providers={providers.filter(({ model }) => model === null)}
                {...shared}
              />
            </div>
          );
        }}
      </QueryState>
      <ConnectDialog
        provider={asked}
        onClose={() => setAsked(null)}
        onDone={() => {
          setAsked(null);
          refresh();
        }}
      />
    </ProfileSection>
  );
};
