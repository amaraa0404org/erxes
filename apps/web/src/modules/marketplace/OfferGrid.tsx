import { IconApps } from '@tabler/icons-react';
import { Empty } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { NoMatches } from '~/components/NoMatches';
import { MadeFor, OfferBadges, OfferMark, OfferPrice } from './OfferParts';
import type { Offer } from './offers';

/** One plugin; the whole card opens it. */
const OfferCard = ({ offer, onOpen }: { offer: Offer; onOpen: () => void }) => (
  <li>
    <button
      type="button"
      onClick={onOpen}
      className="flex size-full cursor-pointer flex-col gap-3 rounded-lg border p-4 text-left transition-colors hover:border-primary/40 hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <span className="flex w-full items-center gap-3">
        <OfferMark offer={offer} />
        <span className="min-w-0 flex-1 truncate font-medium">{offer.title}</span>
      </span>
      <span className="line-clamp-3 text-sm text-muted-foreground">{offer.description}</span>
      <span className="mt-auto flex flex-wrap items-center gap-2">
        <OfferBadges offer={offer} />
        <MadeFor offer={offer} />
        <OfferPrice offer={offer} />
      </span>
    </button>
  </li>
);

const NoPlugins = () => {
  const { t } = useTranslation('marketplace');

  return (
    <Empty>
      <Empty.Header>
        <Empty.Media variant="icon">
          <IconApps />
        </Empty.Media>
        <Empty.Title>{t('empty')}</Empty.Title>
        <Empty.Description>{t('empty-help')}</Empty.Description>
      </Empty.Header>
    </Empty>
  );
};

/** The plugins the search and tab leave, or why there are none. */
export const OfferGrid = ({
  offers,
  filtered,
  onOpen,
}: {
  offers: Offer[];
  /** A search or tab left some out. */
  filtered: boolean;
  onOpen: (name: string) => void;
}) => {
  const { t } = useTranslation('marketplace');

  if (!offers.length) {
    return filtered ? (
      <NoMatches title={t('no-matches')} description={t('no-matches-help')} />
    ) : (
      <NoPlugins />
    );
  }

  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {offers.map((offer) => (
        <OfferCard key={offer.plugin.name} offer={offer} onOpen={() => onOpen(offer.plugin.name)} />
      ))}
    </ul>
  );
};
