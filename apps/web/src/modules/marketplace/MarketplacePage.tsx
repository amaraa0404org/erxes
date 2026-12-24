import type { ExtensionModule, Plugin, SubscriptionInfo } from '@erxes/core-contract';
import { IconBuildingStore, IconSearch } from '@tabler/icons-react';
import { AppBreadcrumb, InputGroup, PageContainer, PageHeader, ScrollArea, Tabs } from 'erxes-ui';
import { parseAsBoolean, parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { QueryState } from '~/components/QueryState';
import { paths } from '~/lib/paths';
import { useSession } from '~/modules/auth/session';
import { ExtensionView } from '~/modules/extensions/ExtensionView';
import { useExtensionSlots } from '~/modules/extensions/useExtensionSlots';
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
    /** The plugin whose sheet is open or, with `buy`, whose price the plans show. */
    plugin: parseAsString,
    buy: parseAsBoolean.withDefault(false),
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
  onSeePlans,
}: {
  list: Plugin[];
  plan: SubscriptionInfo;
  onSeePlans: (() => void) | null;
}) => {
  const offerOf = useOfferOf(plan);
  const [{ q, tab, plugin, buy }, setParams] = useMarketplaceParams();

  // Those made for this country, or for all, before those made for others.
  const offers = list
    .map((item) => offerOf(item))
    .toSorted((a, b) => Number(a.foreign) - Number(b.foreign));

  const installed = offers.filter((offer) => offer.installed);
  const opened = buy ? undefined : offers.find((offer) => offer.plugin.name === plugin);

  return (
    <>
      {offers.length > 0 && <Bar counts={{ all: offers.length, installed: installed.length }} />}
      <OfferGrid
        offers={(tab === 'all' ? offers : installed).filter((offer) => matches(offer, q))}
        filtered={offers.length > 0}
        onOpen={(name) => void setParams({ plugin: name, buy: false })}
      />
      {opened && (
        <OfferSheet
          key={opened.plugin.name}
          offer={opened}
          onSeePlans={onSeePlans}
          onClose={() => void setParams({ plugin: null })}
        />
      )}
    </>
  );
};

/** Plans and prices, drawn by the extension that sells them. */
const Plans = ({ modules }: { modules: ExtensionModule[] }) => {
  const { organization } = useSession();
  const [{ plugin, buy }] = useMarketplaceParams();

  return modules.map((module) => (
    <ExtensionView
      key={`${module.extension}/${module.module}`}
      module={module}
      workspace={{ orgId: organization.id, name: organization.name }}
      plugin={buy ? plugin : null}
    />
  ));
};

const Marketplace = () => {
  const { t } = useTranslation('marketplace');
  const plans = useRef<HTMLDivElement>(null);
  const plan = usePlan();
  const list = usePluginList();
  const modules = useExtensionSlots().data?.marketplace ?? [];
  const [, setParams] = useMarketplaceParams();

  const seePlans = () => {
    void setParams({ buy: true });
    plans.current?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="space-y-1">
        <h1 className="text-lg font-semibold">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('intro')}</p>
      </div>
      {modules.length > 0 && (
        <div ref={plans} className="space-y-6">
          <Plans modules={modules} />
        </div>
      )}
      <QueryState query={plan} className="py-12">
        {(info) => (
          <QueryState query={list} className="py-12">
            {({ data }) => (
              <Plugins list={data} plan={info} onSeePlans={modules.length ? seePlans : null} />
            )}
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
