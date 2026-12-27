import type { AssistantProvider } from '@erxes/core-contract';
import { messageOf, orpc } from '@erxes/core-contract/client';
import { IconCalculator, IconCheck, IconChevronDown, IconPlugConnected } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  buttonVariants,
  Command,
  Empty,
  Popover,
  ScrollArea,
  Switch,
  useToast,
} from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router-dom';
import { DetourLink } from '~/modules/navigation/returnTrip';
import { QueryState } from '~/components/QueryState';
import { paths } from '~/lib/paths';
import { ProviderModelGroups } from '~/modules/assistant/ModelPicker';
import { ProviderLogo } from '~/modules/assistant/ProviderLogo';
import {
  type Listed,
  providerName,
  useAssistantProviders,
  useManagedAi,
} from '~/modules/assistant/providers';
import { CreditsView } from '~/modules/extensions/CreditsView';
import { InfoTip } from '~/modules/automations/builder/Field';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { useCan } from '~/modules/auth/session';
import { usePlan } from '~/modules/plan/usePlan';
import { SettingsActions } from '../components/SettingsPage';
import { useMayOpenIntegrations } from '../integrations/useMayOpenIntegrations';

type Chosen = { provider: AssistantProvider; model: string } | null;

const joined = (group: string, model: string) => (group === model ? model : `${group} · ${model}`);

const ErxesAiUnavailable = () => {
  const { t } = useTranslation('assistant');

  return (
    <Empty variant="outline" size="sm">
      <Empty.Header>
        <Empty.Media variant="icon">
          <IconPlugConnected />
        </Empty.Media>
        <Empty.Title>
          {t('erxes-ai-unavailable', 'Erxes AI is not available right now')}
        </Empty.Title>
      </Empty.Header>
    </Empty>
  );
};

const NoProvider = () => {
  const { t } = useTranslation('assistant', { keyPrefix: 'settings' });

  const orgOnly = useWorkspaces()?.scoped;

  if (useManagedAi()) return <ErxesAiUnavailable />;

  return (
    <Empty variant="outline" size="sm">
      <Empty.Header>
        <Empty.Media variant="icon">
          <IconPlugConnected />
        </Empty.Media>
        <Empty.Title>{t('no-provider', 'No AI provider is connected')}</Empty.Title>
        <Empty.Description>
          {orgOnly
            ? t(
                'workspace-provider',
                'Connect a provider in this workspace’s Integrations for AI employees and automations.',
              )
            : t(
                'no-provider-description',
                'Connect OpenAI, Anthropic or another AI provider in Integrations. The assistant and AI employees run on it.',
              )}
        </Empty.Description>
      </Empty.Header>
      <Empty.Content>
        <DetourLink
          to={paths.settings.aiIntegrations}
          back={t('model-title', 'Model')}
          className={buttonVariants()}
        >
          {t('connect-provider', 'Connect an AI provider')}
        </DetourLink>
      </Empty.Content>
    </Empty>
  );
};

const useSaveDefault = () => {
  const { t } = useTranslation('assistant', { keyPrefix: 'settings' });
  const { toast } = useToast();
  const client = useQueryClient();

  return useMutation(
    orpc.assistant.updateSettings.mutationOptions({
      onSuccess: () => {
        toast({ title: t('model-saved', 'Default model saved') });
        void client.invalidateQueries({ queryKey: orpc.assistant.settings.key() });
      },
      onError: (error) => toast({ variant: 'destructive', title: messageOf(error) }),
    }),
  );
};

const DefaultModelPicker = ({ chosen, listed }: { chosen: Chosen; listed: Listed }) => {
  const { t } = useTranslation('assistant', { keyPrefix: 'settings' });
  const [open, setOpen] = useState(false);
  const labelId = useId();
  const valueId = useId();
  const orgOnly = useWorkspaces()?.scoped;
  const catalog = useQuery(orpc.assistant.models.queryOptions());
  const save = useSaveDefault();

  const pick = (next: Chosen) => {
    save.mutate(
      next
        ? { defaultProvider: next.provider, defaultModel: next.model }
        : { defaultProvider: null, defaultModel: null },
    );
    setOpen(false);
  };

  const automatic = t('model-automatic', 'Automatic');

  const chosenGroup = (choice: NonNullable<Chosen>) =>
    catalog.data?.data.find(
      (entry) =>
        entry.provider === choice.provider && entry.models.some(({ id }) => id === choice.model),
    );

  const modelName = (choice: NonNullable<Chosen>) =>
    chosenGroup(choice)?.models.find((model) => model.id === choice.model)?.name ?? choice.model;

  const name = chosen
    ? joined(chosenGroup(chosen)?.label ?? providerName(chosen.provider, listed), modelName(chosen))
    : automatic;

  return (
    <section className="flex flex-col gap-2 rounded-lg border p-4">
      <div className="flex items-center gap-1.5">
        <h2 id={labelId} className="text-sm font-medium">
          {t('model-label', 'Default model')}
        </h2>
        <InfoTip text={orgOnly ? t('workspace-model') : t('model-help')} />
      </div>
      <Popover open={open} onOpenChange={setOpen}>
        <Popover.Trigger
          disabled={save.isPending}
          aria-labelledby={`${labelId} ${valueId}`}
          render={<Button variant="outline" className="w-full justify-between" />}
        >
          <span id={valueId} className="flex min-w-0 items-center gap-2">
            {chosen && <ProviderLogo {...chosen} />}
            <span className="truncate">{name}</span>
          </span>
          <IconChevronDown aria-hidden className="size-4 shrink-0" />
        </Popover.Trigger>
        <Popover.Content variant="flush" align="start" className="w-80">
          <Command>
            <Command.Input placeholder={t('model-search', 'Find a model')} />
            <Command.List className="max-h-popup">
              <Command.Empty>
                {catalog.isError
                  ? messageOf(catalog.error)
                  : catalog.isPending
                    ? t('model-loading', 'Loading models…')
                    : t('model-none', 'No model matches.')}
              </Command.Empty>
              <Command.Group>
                <Command.Item value="automatic" onSelect={() => pick(null)}>
                  <span className="min-w-0 flex-1 truncate">{automatic}</span>
                  {!chosen && <IconCheck aria-hidden className="size-4" />}
                </Command.Item>
              </Command.Group>
              <ProviderModelGroups
                entries={catalog.data?.data ?? []}
                current={chosen}
                onPick={(provider, model) => pick({ provider, model })}
              />
            </Command.List>
          </Command>
        </Popover.Content>
      </Popover>
    </section>
  );
};

const CodeModeSwitch = ({ enabled }: { enabled: boolean }) => {
  const { t } = useTranslation('assistant', { keyPrefix: 'settings' });
  const { toast } = useToast();
  const client = useQueryClient();
  const id = useId();

  const update = useMutation(
    orpc.assistant.updateSettings.mutationOptions({
      onSuccess: ({ codeMode }) => {
        toast({
          title: codeMode
            ? t('code-mode-on', 'Calculating over many records is on')
            : t('code-mode-off', 'Calculating over many records is off'),
        });
        void client.invalidateQueries({ queryKey: orpc.assistant.settings.key() });
      },
      onError: (error) => toast({ variant: 'destructive', title: messageOf(error) }),
    }),
  );

  return (
    <section className="flex items-center gap-3 rounded-lg border p-4">
      <IconCalculator aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <label htmlFor={id} className="text-sm font-medium">
        {t('code-mode-label', 'Calculate over many records')}
      </label>
      <InfoTip
        text={t(
          'code-mode-help',
          'Writes a short read-only program to total and compare records. Off by default.',
        )}
      />
      <Switch
        id={id}
        className="ml-auto"
        checked={update.variables?.codeMode ?? enabled}
        disabled={update.isPending}
        onCheckedChange={(codeMode) => update.mutate({ codeMode })}
      />
    </section>
  );
};

/** The way to the connected AI providers, whose models the pickers list. */
const ProvidersLink = () => {
  const { t } = useTranslation('assistant', { keyPrefix: 'settings' });
  const mayOpenIntegrations = useMayOpenIntegrations();
  const { data: plan } = usePlan();
  const mayOpen = mayOpenIntegrations && plan?.aiLocked === false;

  return (
    mayOpen && (
      <SettingsActions>
        <Button
          variant="outline"
          nativeButton={false}
          render={
            <DetourLink to={paths.settings.aiIntegrations} back={t('model-title', 'Model')} />
          }
        >
          <IconPlugConnected />
          {t('ai-providers', 'AI providers')}
        </Button>
      </SettingsActions>
    )
  );
};

const Model = () => {
  const providers = useAssistantProviders();
  const settings = useQuery(orpc.assistant.settings.queryOptions());

  return (
    <>
      <ProvidersLink />
      <ScrollArea className="flex-1">
        <div className="mx-auto flex max-w-4xl flex-col gap-4 p-6">
          <CreditsView placement="settings-ai" />
          <QueryState query={providers} isEmpty={({ data }) => !data.length} empty={<NoProvider />}>
            {({ data, locked }) => {
              if (locked) return null;

              const connected = data.map(({ provider }) => provider);

              return (
                <QueryState query={settings}>
                  {({ defaultProvider, defaultModel }) => (
                    <DefaultModelPicker
                      listed={data}
                      chosen={
                        defaultProvider && defaultModel && connected.includes(defaultProvider)
                          ? { provider: defaultProvider, model: defaultModel }
                          : null
                      }
                    />
                  )}
                </QueryState>
              );
            }}
          </QueryState>
          <QueryState query={settings}>
            {({ codeMode }) => <CodeModeSwitch enabled={codeMode} />}
          </QueryState>
        </div>
      </ScrollArea>
    </>
  );
};

/** Settings › AI › Model: the model the assistant and AI employees start on. */
export const AssistantModelPage = () =>
  useCan()('assistant.manage') ? <Model /> : <Navigate to={paths.settings.root} replace />;
