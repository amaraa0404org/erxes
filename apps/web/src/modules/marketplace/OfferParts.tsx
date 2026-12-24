import { Badge, cn, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { countryNames } from '~/lib/region';

import { workspaceTone } from '~/modules/workspaces/workspaces';
import type { Offer } from './offers';

/** The plugin's icon on a tint of its own, picked by its name. */
export const OfferMark = ({ offer: { plugin, icon: Icon } }: { offer: Offer }) => (
  <span
    aria-hidden
    className={cn(
      'flex size-10 shrink-0 items-center justify-center rounded-lg',
      workspaceTone(plugin.name),
    )}
  >
    <Icon className="size-5" />
  </span>
);

/** What this workspace has of the plugin: whether it is in the plan, and whether it needs a look. */
export const OfferBadges = ({
  offer: { plugin, plan, installed, needsPlan, price },
}: {
  offer: Offer;
}) => {
  const { t } = useTranslation('marketplace');

  return (
    <>
      {plan?.access === 'read_only' ? (
        <Badge variant="destructive">{t('read-only')}</Badge>
      ) : needsPlan ? (
        !price && <Badge variant="secondary">{t('outside-plan')}</Badge>
      ) : plugin.needsApproval ? (
        <Badge variant="warning">{t('needs-approval')}</Badge>
      ) : plan?.status === 'past_due' ? (
        <Badge variant="warning">{t('past-due')}</Badge>
      ) : (
        installed && <Badge variant="success">{t('installed')}</Badge>
      )}
    </>
  );
};

/** "Made for Mongolia" when the plugin names countries and this workspace's isn't one. */
export const MadeFor = ({ offer: { plugin, foreign } }: { offer: Offer }) => {
  const { t, i18n } = useTranslation('marketplace');

  if (!foreign) return null;

  return (
    <p className="text-xs text-muted-foreground">
      {t('made-for', {
        countries: countryNames(plugin.manifest?.countries ?? [], i18n.language),
      })}
    </p>
  );
};

/** "From $19 a month", for one the workspace doesn't have yet. */
export const OfferPrice = ({ offer: { price, needsPlan } }: { offer: Offer }) => {
  const { t } = useTranslation('marketplace');
  const fmt = useFormat();

  if (!price || !needsPlan) return null;

  return (
    <span className="text-sm font-medium">
      {t('from-price', { price: fmt.currency(price.amount, price.currency) })}
    </span>
  );
};
