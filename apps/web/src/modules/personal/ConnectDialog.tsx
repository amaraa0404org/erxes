import { orpc } from '@erxes/core-contract/client';
import { IconExternalLink } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, Dialog, Input, Label, PasswordInput } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorLine } from '~/modules/auth/components/AuthParts';
import { type Provider, ProviderMark } from './ProviderMark';

/** What the provider's secret is called: an MCP server's token, GitHub's, an AI's key. */
const secretLabel = (provider: string) => {
  if (provider === 'mcp') return 'bearer';

  return provider === 'github' ? 'token' : 'apiKey';
};

/** The credentials for `provider`, checked with it before they are saved for this person. */
const ConnectForm = ({ provider, onDone }: { provider: Provider; onDone: () => void }) => {
  const { t } = useTranslation('personal');
  const ids = { url: useId(), secret: useId() };
  const [url, setUrl] = useState('');
  const [secret, setSecret] = useState('');
  const mcp = provider.key === 'mcp';

  const connect = useMutation(
    orpc.personal.connect.mutationOptions({ onSuccess: onDone, gcTime: 0 }),
  );

  return (
    <form
      className="grid gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        connect.mutate({ key: provider.key, secret, url: url || undefined });
      }}
    >
      {mcp && (
        <div className="grid gap-1.5">
          <Label htmlFor={ids.url}>{t('server')}</Label>
          <Input
            id={ids.url}
            type="url"
            required
            placeholder="https://"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
          />
        </div>
      )}
      <div className="grid gap-1.5">
        <div className="flex items-baseline justify-between gap-3">
          <Label htmlFor={ids.secret}>{t(secretLabel(provider.key))}</Label>
          {provider.dashboard && (
            <a
              href={provider.dashboard}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1 text-xs font-medium text-primary-text hover:underline"
            >
              {t('getKey')}
              <IconExternalLink aria-hidden className="size-3.5" />
            </a>
          )}
        </div>
        <PasswordInput
          id={ids.secret}
          autoComplete="off"
          value={secret}
          onChange={(event) => setSecret(event.target.value)}
          required={!mcp}
        />
      </div>
      <ErrorLine error={connect.error} />
      <Button type="submit" size="lg" pending={connect.isPending}>
        {t('verify')}
      </Button>
    </form>
  );
};

/** Connects `provider`, or replaces its key; closed while there is none. */
export const ConnectDialog = ({
  provider,
  onClose,
  onDone,
}: {
  provider: Provider | null;
  onClose: () => void;
  onDone: () => void;
}) => {
  const { t } = useTranslation('personal');

  return (
    <Dialog open={provider !== null} onOpenChange={(open) => !open && onClose()}>
      {provider && (
        <Dialog.Content className="max-w-md">
          <div className="mb-2 flex items-center gap-3">
            <ProviderMark provider={provider} />
            <Dialog.Title>{t('connectName', { name: provider.name })}</Dialog.Title>
          </div>
          <ConnectForm provider={provider} onDone={onDone} />
        </Dialog.Content>
      )}
    </Dialog>
  );
};
