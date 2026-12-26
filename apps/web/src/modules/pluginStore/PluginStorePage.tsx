import type { Plugin, SubscriptionInfo } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import type { Store } from '@erxes/extension';
import { IconBuildingStore } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { AppBreadcrumb, PageContainer, PageHeader, ScrollArea } from 'erxes-ui';
import { useQueryState } from 'nuqs';
import { useTranslation } from 'react-i18next';
import { QueryState } from '~/components/QueryState';
import { paths } from '~/lib/paths';
import { useCan, useSession } from '~/modules/auth/session';
import { ExtensionView } from '~/modules/extensions/ExtensionView';
import {
  type ExtensionSlots,
  useExtensionSlots,
  usePluginPrices,
} from '~/modules/extensions/useExtensionSlots';
import { usePlan } from '~/modules/plan/usePlan';
import { PluginList } from './PluginList';
import { usePluginChange } from './usePluginChange';
import { useStorePluginOf } from './useStorePluginOf';

interface Loaded {
  list: Plugin[];
  plan: SubscriptionInfo;
  slots: ExtensionSlots;
}

/** The plugins, with what this workspace and person may do about them. */
const useStore = ({ list, plan, slots }: Loaded): Store => {
  const { organization } = useSession();
  const sells = slots.plugin.length > 0;
  const plugins = list.map(useStorePluginOf(plan, usePluginPrices(sells).data));

  return {
    plugins,
    plans: plan.saas,
    country: organization.country,
    // Without plans, a server that manages its plugins installs them all itself.
    manages: useCan()('plugins.manage') && (plan.saas || !plan.pluginsManaged),
    sells,
    ...usePluginChange(plugins),
    show: (slot, plugin) =>
      slots[slot].map((module) => (
        <ExtensionView
          key={`${module.extension}/${module.module}`}
          module={module}
          workspace={{ orgId: organization.id, name: organization.name }}
          plugin={plugin}
        />
      )),
  };
};

/** The store an extension of this server draws, or the plain list. */
const Plugins = (loaded: Loaded) => {
  const { organization } = useSession();
  const store = useStore(loaded);
  const module = loaded.slots.store;

  if (!module) return <PluginList store={store} />;

  return (
    <ExtensionView
      module={module}
      workspace={{ orgId: organization.id, name: organization.name }}
      store={store}
    />
  );
};

/** This server's plugins, and the one the address names when it is found only by its link. */
const usePluginList = () => {
  const [named] = useQueryState('plugin');
  const name = named ?? '';
  const list = useQuery(orpc.plugins.list.queryOptions());
  const isMissing = Boolean(name) && list.data?.data.some((item) => item.name === name) === false;

  const linked = useQuery(
    orpc.plugins.get.queryOptions({ input: { name }, enabled: isMissing, retry: false }),
  );

  return { list, linked: isMissing && linked.data ? [linked.data] : [] };
};

/** `/marketplace`: this server's plugins. */
export const PluginStorePage = () => {
  const { t } = useTranslation('marketplace');
  const plan = usePlan();
  const { list, linked } = usePluginList();
  const slots = useExtensionSlots();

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
        <div className="mx-auto max-w-6xl p-6">
          <QueryState query={slots} className="py-12">
            {(modules) => (
              <QueryState query={plan} className="py-12">
                {(info) => (
                  <QueryState query={list} className="py-12">
                    {({ data }) => (
                      <Plugins list={[...data, ...linked]} plan={info} slots={modules} />
                    )}
                  </QueryState>
                )}
              </QueryState>
            )}
          </QueryState>
        </div>
      </ScrollArea>
    </PageContainer>
  );
};
