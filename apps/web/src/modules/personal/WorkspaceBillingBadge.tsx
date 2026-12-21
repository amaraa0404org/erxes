import { WORKSPACE_KEY, workspaceOrpc } from '@erxes/core-contract/client';
import { IconCreditCard } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Badge, buttonVariants, IconTip } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { paths } from '~/lib/paths';
import { workspaceAddress } from '~/modules/workspaces/workspaces';

const BillingSummary = z.object({
  plan: z.string().optional(),
  planName: z.string().optional(),
  status: z.string().optional(),
  standing: z.string().optional(),
  seats: z.number().nullable().optional(),
  seatsUsed: z.number().optional(),
  overSeatLimit: z.boolean().optional(),
  viewer: z.object({ owner: z.boolean().optional() }).optional(),
});

type BillingSummary = z.infer<typeof BillingSummary>;

const badgeVariantOf = (summary: BillingSummary) => {
  if (
    summary.standing === 'suspended' ||
    summary.standing === 'read_only' ||
    summary.status === 'past_due'
  ) {
    return 'destructive' as const;
  }

  if (summary.overSeatLimit) return 'warning' as const;

  if (summary.status === 'trialing') return 'info' as const;

  return 'muted' as const;
};

/** Compact plan, seat count and billing standing badge for one workspace card. */
export const WorkspaceBillingBadge = ({
  orgId,
  userId,
  name,
}: {
  orgId: string;
  userId: string;
  name: string;
}) => {
  const { t } = useTranslation('personal');

  const query = useQuery({
    queryKey: [WORKSPACE_KEY, orgId, userId, 'billing-summary'],
    queryFn: () =>
      workspaceOrpc(orgId, userId).workspaces.billing.call({
        organizationId: orgId,
        operation: 'summary',
        input: {},
      }),
    retry: false,
    staleTime: 60_000,
  });

  const parsed = query.data ? BillingSummary.safeParse(query.data) : null;

  if (!parsed?.success) return null;

  const summary = parsed.data;
  const planLabel = summary.planName || summary.plan;

  if (!planLabel) return null;

  const seatText =
    summary.seatsUsed === undefined
      ? null
      : summary.seats != null
        ? t('billingSeatsOf', { used: summary.seatsUsed, total: summary.seats })
        : t('billingSeatsUsed', { count: summary.seatsUsed });

  const standingText =
    summary.standing === 'suspended'
      ? t('billingSuspended')
      : summary.standing === 'read_only'
        ? t('billingReadOnly')
        : summary.status === 'past_due'
          ? t('billingPastDue')
          : summary.overSeatLimit
            ? t('billingOverLimit')
            : null;

  const label = [planLabel, seatText, standingText].filter(Boolean).join(' · ');
  const billingLabel = t('openBilling', { name });

  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <Badge variant={badgeVariantOf(summary)} size="sm">
        {label}
      </Badge>
      {summary.viewer?.owner && (
        <IconTip label={billingLabel}>
          <a
            href={workspaceAddress(orgId, paths.settings.billing)}
            aria-label={billingLabel}
            className={buttonVariants({ size: 'icon', variant: 'ghost', tone: 'muted' })}
          >
            <IconCreditCard />
          </a>
        </IconTip>
      )}
    </div>
  );
};
