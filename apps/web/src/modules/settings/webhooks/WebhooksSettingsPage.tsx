import { paths } from '~/lib/paths';
import { IconWebhook } from '@tabler/icons-react';
import { skipToken, useQuery } from '@tanstack/react-query';
import { Empty, ScrollArea } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router-dom';
import { QueryState } from '~/components/QueryState';
import { ShownOnce } from '~/components/ShownOnce';
import { orpc } from '@erxes/core-contract/client';
import { useCan } from '~/modules/auth/session';
import { NewWebhook } from './NewWebhook';
import { WebhookRow } from './WebhookRow';
import { SettingsActions } from '../components/SettingsPage';

const NoWebhooks = () => {
  const { t } = useTranslation('settings', { keyPrefix: 'webhooks' });

  return (
    <Empty>
      <Empty.Header>
        <Empty.Media variant="icon">
          <IconWebhook />
        </Empty.Media>
        <Empty.Title>{t('empty', 'No webhooks yet')}</Empty.Title>
        <Empty.Description>
          {t('empty-description', 'Send customer, company and plugin events to your own systems.')}
        </Empty.Description>
      </Empty.Header>
    </Empty>
  );
};

/** Settings › Webhooks: endpoints that receive the organisation's events, with each delivery's outcome. */
export const WebhooksSettingsPage = () => {
  const { t } = useTranslation('settings', { keyPrefix: 'webhooks' });
  const can = useCan();
  const [secret, setSecret] = useState<string | null>(null);

  const webhooks = useQuery(
    orpc.webhooks.list.queryOptions({ input: can('webhooks.manage') ? undefined : skipToken }),
  );

  if (!can('webhooks.manage')) return <Navigate to={paths.settings.root} replace />;

  return (
    <>
      <SettingsActions>
        <NewWebhook onCreated={setSecret} />
      </SettingsActions>
      <ScrollArea className="flex-1">
        <div className="mx-auto max-w-4xl space-y-3 p-6">
          <QueryState
            query={webhooks}
            className="py-12"
            isEmpty={({ data }) => !data.length}
            empty={<NoWebhooks />}
          >
            {({ data }) => (
              <ul className="space-y-2">
                {data.map((webhook) => (
                  <WebhookRow key={webhook.id} webhook={webhook} onSecret={setSecret} />
                ))}
              </ul>
            )}
          </QueryState>
        </div>
      </ScrollArea>
      {secret && (
        <ShownOnce
          value={secret}
          title={t('secret-title', 'Signing secret')}
          description={t(
            'secret-description',
            "Copy it now: it won't be shown again. Every request carries Erxes-Signature: t=<time>,v1=<HMAC-SHA256 of '<time>.<body>' with this secret>.",
          )}
          onClose={() => setSecret(null)}
        />
      )}
    </>
  );
};
