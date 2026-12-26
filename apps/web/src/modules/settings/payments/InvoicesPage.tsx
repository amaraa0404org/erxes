import { paths } from '~/lib/paths';
import { type Invoice, InvoiceStatus } from '@erxes/core-contract';
import { IconFileInvoice } from '@tabler/icons-react';
import { skipToken, useQuery } from '@tanstack/react-query';
import { Badge, Empty, ScrollArea, Select, useMoney } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router-dom';
import { QueryState } from '~/components/QueryState';
import { orpc } from '@erxes/core-contract/client';
import { useCan } from '~/modules/auth/session';
import { SettingsActions } from '../components/SettingsPage';
import { InvoiceDetails } from './InvoiceDetails';
import { STATUS_BADGE } from './invoiceStatus';

type StatusFilter = Invoice['status'] | 'all';

const InvoiceRow = ({ invoice, onOpen }: { invoice: Invoice; onOpen: () => void }) => {
  const { t } = useTranslation('settings', { keyPrefix: 'payments' });
  const money = useMoney();

  return (
    <li>
      <button
        type="button"
        className="flex w-full items-center gap-3 p-3 text-left hover:bg-muted/50"
        onClick={onOpen}
      >
        <Badge variant={STATUS_BADGE[invoice.status]}>
          {t(`status.${invoice.status}`, invoice.status)}
        </Badge>
        <span className="font-medium">{money(invoice.amount, invoice.currency)}</span>
        {invoice.refundedAmount > 0 && invoice.status !== 'refunded' && (
          <span className="text-xs text-muted-foreground">
            {t('partly-refunded', '−{{amount}} refunded', {
              amount: money(invoice.refundedAmount, invoice.currency),
            })}
          </span>
        )}
        <span className="truncate">{invoice.description}</span>
        <span className="ml-auto text-xs text-muted-foreground">
          {invoice.source} · {invoice.referenceType} {invoice.referenceId}
        </span>
      </button>
    </li>
  );
};

const StatusSelect = ({
  value,
  onChange,
}: {
  value: StatusFilter;
  onChange: (status: StatusFilter) => void;
}) => {
  const { t } = useTranslation('settings', { keyPrefix: 'payments' });

  return (
    <Select
      value={value}
      onValueChange={(next) =>
        onChange(InvoiceStatus.options.find((option) => option === next) ?? 'all')
      }
    >
      <Select.Trigger className="w-40" aria-label={t('status-label', 'Status')}>
        <Select.Value />
      </Select.Trigger>
      <Select.Content>
        <Select.Item value="all">{t('status-all', 'All statuses')}</Select.Item>
        {InvoiceStatus.options.map((item) => (
          <Select.Item key={item} value={item}>
            {t(`status.${item}`, item)}
          </Select.Item>
        ))}
      </Select.Content>
    </Select>
  );
};

const NoInvoices = () => {
  const { t } = useTranslation('settings', { keyPrefix: 'payments' });

  return (
    <Empty>
      <Empty.Header>
        <Empty.Media variant="icon">
          <IconFileInvoice />
        </Empty.Media>
        <Empty.Title>{t('no-invoices', 'No invoices yet')}</Empty.Title>
      </Empty.Header>
    </Empty>
  );
};

/** Settings › Payments › Invoices: the latest invoices; one opens with its refunds. */
export const InvoicesPage = () => {
  const canManage = useCan()('payments.manage');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [open, setOpen] = useState<Invoice | null>(null);

  const invoices = useQuery(
    orpc.payments.invoices.queryOptions({
      input: canManage ? { limit: 50, ...(status === 'all' ? {} : { status }) } : skipToken,
    }),
  );

  if (!canManage) return <Navigate to={paths.settings.root} replace />;

  return (
    <>
      <SettingsActions>
        <StatusSelect value={status} onChange={setStatus} />
      </SettingsActions>
      <ScrollArea className="flex-1">
        <div className="mx-auto max-w-4xl p-6">
          <QueryState
            query={invoices}
            className="py-12"
            isEmpty={({ data }) => !data.length}
            empty={<NoInvoices />}
          >
            {({ data }) => (
              <ul className="divide-y rounded-lg border text-sm">
                {data.map((invoice) => (
                  <InvoiceRow key={invoice.id} invoice={invoice} onOpen={() => setOpen(invoice)} />
                ))}
              </ul>
            )}
          </QueryState>
        </div>
      </ScrollArea>
      {open && <InvoiceDetails invoice={open} onClose={() => setOpen(null)} />}
    </>
  );
};
