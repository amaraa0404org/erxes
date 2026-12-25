import type { PersonalIdentity } from '@erxes/core-contract';
import { messageOf, orpc } from '@erxes/core-contract/client';
import { IconDots, IconEye, IconEyeOff, IconKey, IconStar, IconUnlink } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Badge, Button, DropdownMenu, Spinner, useConfirm, useToast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorLine } from '~/modules/auth/components/AuthParts';
import { ModelPicker } from './ModelPicker';
import { usePersonalSave } from './personalSave';
import { type Provider, ProviderMark, type Vault } from './ProviderMark';

type Connection = Vault['connections'][number];

/** What an app's connection reaches, such as its repositories, once asked for. */
const useResources = (id: string) => {
  const inspect = useMutation(orpc.personal.inspect.mutationOptions({ gcTime: 0 }));

  return {
    names: inspect.data,
    error: inspect.error,
    pending: inspect.isPending,
    toggle: () => (inspect.data ? inspect.reset() : inspect.mutate({ id })),
  };
};

const ResourceList = ({ names }: { names: string[] }) => {
  const { t } = useTranslation('personal');

  return (
    <ul className="flex max-h-56 flex-wrap gap-1.5 overflow-y-auto">
      {names.length ? (
        names.map((name) => (
          <li key={name} className="max-w-full">
            <Badge variant="secondary">
              <span className="truncate">{name}</span>
            </Badge>
          </li>
        ))
      ) : (
        <li className="text-sm text-muted-foreground">{t('none')}</li>
      )}
    </ul>
  );
};

const useDisconnect = (connection: Connection, onGone: () => void) => {
  const { t } = useTranslation('personal');
  const { confirm } = useConfirm();
  const { toast } = useToast();

  const remove = useMutation(
    orpc.personal.disconnect.mutationOptions({
      onSuccess: () => {
        toast({ title: t('disconnected', { name: connection.name }) });
        onGone();
      },
      onError: (error) => toast({ variant: 'destructive', title: messageOf(error) }),
    }),
  );

  return {
    pending: remove.isPending,
    ask: () =>
      void confirm({
        message: t('confirmDisconnect', { name: connection.name }),
        options: { description: t('confirmDisconnectHelp'), okLabel: t('disconnect') },
      }).then(() => remove.mutate({ id: connection.id })),
  };
};

/** One saved connection: an AI provider with its model, or an app with what it reaches. */
export const ConnectionRow = ({
  connection,
  provider,
  person,
  onReplace,
  onChanged,
}: {
  connection: Connection;
  provider: Provider;
  person: PersonalIdentity;
  onReplace: () => void;
  onChanged: () => void;
}) => {
  const { t } = useTranslation('personal');
  const save = usePersonalSave();
  const resources = useResources(connection.id);
  const disconnect = useDisconnect(connection, onChanged);
  const { model, models, key } = provider;
  const isDefault = model !== null && person.assistantProvider === key;

  return (
    <li className="grid gap-3 p-4 sm:px-5">
      <div className="flex flex-wrap items-center gap-3">
        <ProviderMark provider={provider} />
        <div className="flex min-w-32 flex-1 items-center gap-2">
          <span className="truncate text-sm font-semibold">{connection.name}</span>
          {isDefault && <Badge>{t('defaultModel')}</Badge>}
        </div>
        {model !== null && (
          <ModelPicker
            provider={key}
            models={models}
            current={isDefault ? (person.assistantModel ?? model) : model}
          />
        )}
        <DropdownMenu>
          <DropdownMenu.Trigger
            render={
              <Button
                variant="ghost"
                size="icon"
                tone="muted"
                disabled={disconnect.pending}
                aria-label={t('spaceActions', { name: connection.name })}
              />
            }
          >
            {resources.pending ? <Spinner size="sm" /> : <IconDots />}
          </DropdownMenu.Trigger>
          <DropdownMenu.Content align="end">
            {model !== null && !isDefault && (
              <DropdownMenu.Item
                onClick={() => save.mutate({ assistantProvider: key, assistantModel: model })}
              >
                <IconStar />
                {t('makeDefault')}
              </DropdownMenu.Item>
            )}
            {model === null ? (
              <DropdownMenu.Item onClick={resources.toggle}>
                {resources.names ? <IconEyeOff /> : <IconEye />}
                {resources.names ? t('hide') : t('inspect')}
              </DropdownMenu.Item>
            ) : (
              <DropdownMenu.Item onClick={onReplace}>
                <IconKey />
                {t('replace')}
              </DropdownMenu.Item>
            )}
            <DropdownMenu.Item variant="destructive" onClick={disconnect.ask}>
              <IconUnlink />
              {t('disconnect')}
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu>
      </div>
      <ErrorLine error={resources.error} />
      {resources.names && <ResourceList names={resources.names} />}
    </li>
  );
};
