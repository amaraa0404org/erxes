import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, ScrollArea, useToast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link, Navigate } from 'react-router-dom';
import { QueryState } from '~/components/QueryState';
import type { PaymentGateway } from '@erxes/core-contract';
import { messageOf, orpc } from '@erxes/core-contract/client';
import { paths } from '~/lib/paths';
import { useCan } from '~/modules/auth/session';
import { IntegrationSection, useSections } from '../integrations/BrowseIntegrations';
import { logoUrlOf } from '../integrations/logos';

type Gateway = PaymentGateway;

/** A gateway's logo, as Settings › Integrations shows it; its first letter when core has none. */
const GatewayLogo = ({ gateway }: { gateway: Gateway }) => {
  const url = logoUrlOf(gateway.key);

  if (url) return <img src={url} alt="" className="size-8 shrink-0 rounded-sm object-contain" />;

  return (
    <span
      aria-hidden
      className="flex size-8 shrink-0 items-center justify-center rounded-sm border font-semibold"
    >
      {gateway.integrationName.charAt(0).toUpperCase()}
    </span>
  );
};

/**
 * One connected gateway: its service, its own name, whether it's on, and whether invoices that
 * name no gateway go through it. Its keys are set up on a page of its own.
 */
const GatewayRow = ({
  gateway,
  isDefault,
  onDefault,
  pending,
}: {
  gateway: Gateway;
  isDefault: boolean;
  onDefault: () => void;
  pending: boolean;
}) => {
  const { t } = useTranslation('settings', { keyPrefix: 'payments' });
  const { t: tc } = useTranslation('settings', { keyPrefix: 'integrations.connection' });
  const active = gateway.status === 'active';

  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3">
      <GatewayLogo gateway={gateway} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-sm font-medium">
          {gateway.name}
          {isDefault && <Badge variant="secondary">{t('default', 'Default')}</Badge>}
          {!active && <Badge variant="muted">{t('off', 'Off')}</Badge>}
        </div>
        <p className="truncate text-xs text-muted-foreground">
          {gateway.integrationName} · {tc(`pays.${gateway.pays}`, gateway.pays)}
        </p>
      </div>
      {!isDefault && active && (
        <Button size="sm" variant="ghost" disabled={pending} onClick={onDefault}>
          {t('make-default', 'Make default')}
        </Button>
      )}
      <Button
        size="sm"
        variant="outline"
        nativeButton={false}
        render={<Link to={paths.settings.gateway(gateway.key)} />}
      >
        {t('set-up', 'Set up')}
      </Button>
    </li>
  );
};

/**
 * The connected gateways, the default marked. Invoices from core and every plugin go through the
 * default unless they name a gateway or it doesn't take their currency; with none, the oldest.
 */
const Gateways = ({ gateways }: { gateways: Gateway[] }) => {
  const { t } = useTranslation('settings', { keyPrefix: 'payments' });
  const { toast } = useToast();
  const client = useQueryClient();
  const settings = useQuery(orpc.payments.settings.queryOptions());

  const save = useMutation(
    orpc.payments.saveSettings.mutationOptions({
      onSuccess: (saved) => client.setQueryData(orpc.payments.settings.queryKey(), saved),
      onError: (error) =>
        toast({
          variant: 'destructive',
          title: t('save-failed', 'Could not save'),
          description: messageOf(error),
        }),
    }),
  );

  const chosen = settings.data?.defaultGatewayId ?? null;
  const on = gateways.filter((gateway) => gateway.status === 'active');

  // No default picked: the oldest one that's on and paid on the spot takes the invoices.
  const defaultId =
    (
      on.find((gateway) => gateway.id === chosen) ??
      on.find((gateway) => gateway.pays !== 'installments') ??
      on[0]
    )?.id ?? null;

  return (
    <section className="space-y-2">
      <h2 className="text-sm font-medium text-muted-foreground">{t('connected')}</h2>
      <ul className="divide-y rounded-lg border">
        {gateways.map((gateway) => (
          <GatewayRow
            key={gateway.id}
            gateway={gateway}
            isDefault={gateway.id === defaultId}
            pending={save.isPending}
            onDefault={() => save.mutate({ defaultGatewayId: gateway.id })}
          />
        ))}
      </ul>
    </section>
  );
};

/** The services a gateway can be connected with, those not connected yet. */
const AvailableGateways = ({ connected }: { connected: Gateway[] }) => {
  const { t } = useTranslation('settings', { keyPrefix: 'payments' });
  const { sections, listed } = useSections('', 'payments');
  const keys = new Set(connected.map((gateway) => gateway.key));

  return (
    <QueryState query={listed}>
      {() =>
        sections.map(({ category, items }) => {
          const available = items.filter(({ integration }) => !keys.has(integration.key));

          return (
            available.length > 0 && (
              <IntegrationSection key={category} title={t('available')} items={available} />
            )
          );
        })
      }
    </QueryState>
  );
};

/** Settings › Payments: the connected gateways with the default marked, and those to connect. */
export const GatewaysPage = () => {
  const canManage = useCan()('payments.manage');

  const gateways = useQuery(
    orpc.payments.gateways.queryOptions({ input: canManage ? undefined : skipToken }),
  );

  if (!canManage) return <Navigate to={paths.settings.root} replace />;

  return (
    <ScrollArea className="flex-1">
      <div className="mx-auto max-w-4xl space-y-8 p-6">
        <QueryState query={gateways} className="py-12">
          {({ data }) => (
            <>
              {data.length > 0 && <Gateways gateways={data} />}
              <AvailableGateways connected={data} />
            </>
          )}
        </QueryState>
      </div>
    </ScrollArea>
  );
};
