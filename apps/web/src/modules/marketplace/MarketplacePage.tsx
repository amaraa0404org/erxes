import type { ExtensionModule, Plugin, SubscriptionInfo } from '@erxes/core-contract';
import { IconBuildingStore, IconSearch } from '@tabler/icons-react';
import { AppBreadcrumb, InputGroup, PageContainer, PageHeader, ScrollArea, Tabs } from 'erxes-ui';
import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs';
import { useTranslation } from 'react-i18next';
import { QueryState } from '~/components/QueryState';
import { paths } from '~/lib/paths';
import { useSession } from '~/modules/auth/session';
import { ExtensionView } from '~/modules/extensions/ExtensionView';
import { useExtensionSlots, usePluginPrices } from '~/modules/extensions/useExtensionSlots';
import { usePlan } from '~/modules/plan/usePlan';
import { OfferGrid } from './OfferGrid';
import { type Offer, useOfferOf, usePluginList } from './offers';
import { OfferSheet } from './OfferSheet';

const TABS = ['all', 'installed'] as const;

type Tab = (typeof TABS)[number];

const useMarketplaceParams = () =>
  useQueryStates({
    q: parseAsString.withDefault(''),
    tab: parseAsStringLiteral(TABS).withDefault('all'),
    /** The plugin whose sheet is open. */
    plugin: parseAsString,
  });

const matches = ({ title, description }: Offer, search: string) =>
  `${title} ${description}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase());

/** What the list shows: the tab, and a search. */
const Bar = ({ counts }: { counts: Record<Tab, number> }) => {
  const { t } = useTranslation('marketplace');
  const [{ q, tab }, setParams] = useMarketplaceParams();

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Tabs value={tab} onValueChange={(next) => void setParams({ tab: next })}>
        <Tabs.List variant="flush" className="h-9">
          {TABS.map((item) => (
            <Tabs.Trigger key={item} value={item}>
              {t(item)}
              <span className="ml-1 text-xs text-muted-foreground">{counts[item]}</span>
            </Tabs.Trigger>
          ))}
        </Tabs.List>
      </Tabs>
      <InputGroup className="h-8 w-full sm:w-64">
        <InputGroup.Addon>
          <IconSearch className="pointer-events-none size-3.5" />
        </InputGroup.Addon>
        <InputGroup.Input
          type="search"
          placeholder={t('search')}
          aria-label={t('search')}
          value={q}
          onChange={(event) => void setParams({ q: event.target.value })}
        />
      </InputGroup>
    </div>
  );
};

/** Every plugin of this server, and the open one's sheet. */
const Plugins = ({
  list,
  plan,
  shops,
}: {
  list: Plugin[];
  plan: SubscriptionInfo;
  /** What sells a plugin, in its sheet. */
  shops: ExtensionModule[];
}) => {
  const prices = usePluginPrices(shops.length > 0).data;
  const offerOf = useOfferOf(plan, prices);
  const [{ q, tab, plugin }, setParams] = useMarketplaceParams();

  // Those made for this country, or for all, before those made for others.
  const offers = list
    .map((item) => offerOf(item))
    .toSorted((a, b) => Number(a.foreign) - Number(b.foreign));

  const installed = offers.filter((offer) => offer.installed);
  const opened = offers.find((offer) => offer.plugin.name === plugin);

  return (
    <>
      {offers.length > 0 && <Bar counts={{ all: offers.length, installed: installed.length }} />}
      <OfferGrid
        offers={(tab === 'all' ? offers : installed).filter((offer) => matches(offer, q))}
        filtered={offers.length > 0}
        onOpen={(name) => void setParams({ plugin: name })}
      />
      {opened && (
        <OfferSheet
          key={opened.plugin.name}
          offer={opened}
          shops={shops}
          onClose={() => void setParams({ plugin: null })}
        />
      )}
    </>
  );
};

/** What extensions put above the plugins. */
const Above = ({ modules }: { modules: ExtensionModule[] }) => {
  const { organization } = useSession();

  return modules.map((module) => (
    <ExtensionView
      key={`${module.extension}/${module.module}`}
      module={module}
      workspace={{ orgId: organization.id, name: organization.name }}
    />
  ));
};

const Marketplace = () => {
  const { t } = useTranslation('marketplace');
  const plan = usePlan();
  const list = usePluginList();
  const slots = useExtensionSlots().data;

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="space-y-1">
        <h1 className="text-lg font-semibold">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('intro')}</p>
      </div>
      <Above modules={slots?.marketplace ?? []} />
      <QueryState query={plan} className="py-12">
        {(info) => (
          <QueryState query={list} className="py-12">
            {({ data }) => <Plugins list={data} plan={info} shops={slots?.plugin ?? []} />}
          </QueryState>
        )}
      </QueryState>
    </div>
  );
};

/** `/marketplace`: what the workspace can add, what it has, and what that costs. */
export const MarketplacePage = () => {
  const { t } = useTranslation('marketplace');

  return (
    <PageContainer>
      <PageHeader>
        <PageHeader.Start>
          <AppBreadcrumb
            items={[{ label: t('title'), to: paths.marketplace.root, icon: IconBuildingStore }]}
          />
        </PageHeader.Start>
      </PageHeader>
      <ScrollArea className="flex-1">
        <Marketplace />
      </ScrollArea>
    </PageContainer>
  );
};
