import { IconCreditCard } from '@tabler/icons-react';
import { AppBreadcrumb, PageContainer, PageHeader, ScrollArea } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router-dom';
import { QueryState } from '~/components/QueryState';
import { paths } from '~/lib/paths';
import { useSession } from '~/modules/auth/session';
import { ExtensionView } from '~/modules/extensions/ExtensionView';
import { useExtensionSlots } from '~/modules/extensions/useExtensionSlots';

/** Settings › Billing: drawn by the extension that bills this server's workspaces. */
export const BillingPage = () => {
  const { t } = useTranslation('workspace', { keyPrefix: 'billing' });
  const { organization } = useSession();
  const slots = useExtensionSlots();

  return (
    <PageContainer>
      <PageHeader>
        <PageHeader.Start>
          <AppBreadcrumb
            items={[{ label: t('title'), to: paths.settings.billing, icon: IconCreditCard }]}
          />
        </PageHeader.Start>
      </PageHeader>
      <ScrollArea className="flex-1">
        <div className="mx-auto max-w-4xl p-6">
          <QueryState query={slots} className="py-12">
            {({ billing }) =>
              billing ? (
                <ExtensionView
                  module={billing}
                  workspace={{ orgId: organization.id, name: organization.name }}
                  placement="billing"
                />
              ) : (
                <Navigate to={paths.settings.general} replace />
              )
            }
          </QueryState>
        </div>
      </ScrollArea>
    </PageContainer>
  );
};
