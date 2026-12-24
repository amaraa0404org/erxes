import { orpc } from '@erxes/core-contract/client';
import { useMutation } from '@tanstack/react-query';
import { Button, Input, Label, Spinner } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorLine } from '~/modules/auth/components/AuthParts';

/** What the provider's secret is called: an MCP server's token, GitHub's, an AI's key. */
const secretLabel = (provider: string) => {
  if (provider === 'mcp') return 'bearer';

  return provider === 'github' ? 'token' : 'apiKey';
};

/** The credentials for `provider`, checked with it before they are saved for this person. */
export const ConnectForm = ({
  provider,
  onDone,
  onCancel,
}: {
  provider: string;
  onDone: () => void;
  onCancel?: () => void;
}) => {
  const { t } = useTranslation('personal');
  const ids = { url: useId(), secret: useId() };
  const [url, setUrl] = useState('');
  const [secret, setSecret] = useState('');

  const connect = useMutation(
    orpc.personal.connect.mutationOptions({ onSuccess: onDone, gcTime: 0 }),
  );

  return (
    <form
      className="grid gap-3 rounded-lg border border-border/75 bg-muted/35 p-4"
      onSubmit={(event) => {
        event.preventDefault();
        connect.mutate({ key: provider, secret, url: url || undefined });
      }}
    >
      {provider === 'mcp' && (
        <div className="grid gap-1.5">
          <Label htmlFor={ids.url}>{t('server')}</Label>
          <Input
            id={ids.url}
            type="url"
            required
            value={url}
            onChange={(event) => setUrl(event.target.value)}
          />
        </div>
      )}
      <div className="grid gap-1.5">
        <Label htmlFor={ids.secret}>{t(secretLabel(provider))}</Label>
        <Input
          id={ids.secret}
          type="password"
          autoComplete="off"
          value={secret}
          onChange={(event) => setSecret(event.target.value)}
          required={provider !== 'mcp'}
        />
      </div>
      <ErrorLine error={connect.error} />
      <div className="flex flex-wrap justify-end gap-2">
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel} disabled={connect.isPending}>
            {t('cancel')}
          </Button>
        )}
        <Button type="submit" disabled={connect.isPending}>
          {connect.isPending && <Spinner size="sm" />}
          {t('verify')}
        </Button>
      </div>
    </form>
  );
};
