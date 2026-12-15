import { messageOf, orpc } from '@erxes/core-contract/client';
import { IconAlertTriangle, IconCreditCard, IconRefresh } from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  AppBreadcrumb,
  Button,
  PageContainer,
  PageHeader,
  ScrollArea,
  Spinner,
} from 'erxes-ui';
import { lazy, Suspense, useState } from 'react';
import { ErrorBoundary, type FallbackProps } from 'react-error-boundary';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import { useSession } from '~/modules/auth/session';
import { z } from 'zod';
import { loadBillingSettings } from './billingRemote';

/** billing-ui's component, loaded on first render; each try after a failure loads it again. */
const lazyBillingSettings = () => lazy(async () => ({ default: await loadBillingSettings() }));

/** billing-ui's page for one organisation, with a client that only reaches that organisation. */
const BillingSettingsRemote = ({
  organizationId,
  remote: BillingSettings,
}: {
  organizationId: string;
  remote: ReturnType<typeof lazyBillingSettings>;
}) => {
  const queryClient = useQueryClient();

  return (
    <BillingSettings
      organizationId={organizationId}
      client={(operation, input) =>
        orpc.workspaces.billing.call({ organizationId, operation, input })
      }
      onPlanChanged={() => {
        void queryClient.invalidateQueries({ queryKey: orpc.saas.key() });
        void queryClient.invalidateQueries({ queryKey: orpc.workspaces.key() });
      }}
    />
  );
};

const Summary = z.object({
  organizationId: z.string(),
  planName: z.string(),
  status: z.string(),
  seats: z.number(),
  seatsUsed: z.number(),
});

/** The billing service may still answer even when its UI isn't reachable. */
const BillingSummary = () => {
  const { t } = useTranslation('workspace', { keyPrefix: 'billing' });
  const { organization } = useSession();

  const summary = useQuery(
    orpc.workspaces.billing.queryOptions({
      input: { organizationId: organization.id, operation: 'summary', input: {} },
      retry: false,
    }),
  );

  const plan = Summary.safeParse(summary.data).data;

  if (summary.isPending) return <Spinner area="lg" />;

  if (plan?.organizationId !== organization.id) {
    return <p>{t('summary-unavailable', 'Plan details are unavailable. Try again later.')}</p>;
  }

  return (
    <div className="space-y-2 rounded-lg border p-4">
      <h2 className="font-semibold">{plan.planName}</h2>
      <p>{t('usage', '{{status}} · {{seatsUsed}} of {{seats}} seats in use', plan)}</p>
    </div>
  );
};

/** billing-ui didn't load or stopped: say so, offer a retry, and show the plan read only. */
const BillingFallback = ({ error, resetErrorBoundary }: FallbackProps) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'billing' });

  return (
    <div className="space-y-6">
      <Alert variant="warning">
        <IconAlertTriangle />
        <Alert.Title>{t('unavailable', 'Billing can’t load right now')}</Alert.Title>
        <Alert.Description>
          <p>{messageOf(error)}</p>
          <p>{t('read-only', 'You can make changes once billing is back.')}</p>
          <Button variant="outline" size="sm" className="mt-2" onClick={resetErrorBoundary}>
            <IconRefresh />
            {t('retry', 'Try again')}
          </Button>
        </Alert.Description>
      </Alert>
      <BillingSummary />
    </div>
  );
};

/**
 * Settings › Plan & billing: billing-ui's `BillingSettings`, loaded from its own deployment.
 * It mounts afresh for each organisation and reaches billing only through core.
 */
export const BillingPage = () => {
  const { t } = useTranslation('workspace', { keyPrefix: 'billing' });
  const { organization } = useSession();
  const [remote, setRemote] = useState(lazyBillingSettings);

  return (
    <PageContainer>
      <PageHeader>
        <PageHeader.Start>
          <AppBreadcrumb
            items={[
              {
                label: t('title', 'Plan & billing'),
                to: paths.settings.billing,
                icon: IconCreditCard,
              },
            ]}
          />
        </PageHeader.Start>
      </PageHeader>
      <ScrollArea className="flex-1">
        <div className="mx-auto max-w-4xl p-6">
          <ErrorBoundary
            FallbackComponent={BillingFallback}
            resetKeys={[organization.id]}
            onReset={() => setRemote(() => lazyBillingSettings())}
          >
            <Suspense fallback={<Spinner area="lg" />}>
              <BillingSettingsRemote
                key={organization.id}
                organizationId={organization.id}
                remote={remote}
              />
            </Suspense>
          </ErrorBoundary>
        </div>
      </ScrollArea>
    </PageContainer>
  );
};
