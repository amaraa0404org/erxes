import type { Plugin, PluginPrice, SubscriptionInfo } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { IconApps } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import type { ComponentType } from 'react';
import { pluginApps, pluginBasePath } from '~/modules/plugins/pluginConfig';
import { usePluginText } from '~/modules/plugins/pluginText';
import { usePlugins } from '~/modules/plugins/usePlugins';
import { useSession } from '~/modules/auth/session';

type PlanEntry = SubscriptionInfo['plugins'][number];

type OfferAction = 'install' | 'approve' | 'uninstall';

/** A plugin as the Marketplace offers it to this workspace. */
export interface Offer {
  plugin: Plugin;
  title: string;
  description: string;
  icon: ComponentType<{ className?: string }>;
  installed: boolean;
  /** Its line in the workspace's plan; null where it has none. */
  plan: PlanEntry | null;
  /** Plans decide here, and this workspace's doesn't have it, or no longer does. */
  needsPlan: boolean;
  /** What it costs a month at least, where it is sold. */
  price: PluginPrice | null;
  /** Its first page, once it is installed and has one. */
  opens: string | null;
  /** Made for other countries than this workspace's. It may still be installed. */
  foreign: boolean;
  /** What whoever manages plugins may do about it. */
  actions: OfferAction[];
}

const planLacks = ({ saas }: SubscriptionInfo, entry: PlanEntry | null) =>
  saas && (!entry || entry.access === 'off' || entry.access === 'read_only');

const madeElsewhere = (countries: string[], country: string | null) =>
  countries.length > 0 && !(country && countries.includes(country));

const actionsOf = (
  plugin: Plugin,
  { installed, managed, bought }: { installed: boolean; managed: boolean; bought: boolean },
): OfferAction[] => {
  if (managed) return [];

  if (!installed) return ['install'];

  const approve: OfferAction[] = plugin.needsApproval ? ['approve'] : [];

  // What was bought goes away where it was bought, or they would keep paying for it.
  return bought ? approve : [...approve, 'uninstall'];
};

/** Makes each plugin's offer, given the workspace's plan. */
export const useOfferOf = (plan: SubscriptionInfo, prices?: Map<string, PluginPrice>) => {
  const { plugins: loaded } = usePlugins();
  const text = usePluginText();
  const { country } = useSession().organization;

  return (plugin: Plugin): Offer => {
    const { name, manifest, installation } = plugin;
    const installed = installation?.status === 'active';
    const entry = plan.plugins.find((item) => item.code === name) ?? null;
    const needsPlan = planLacks(plan, entry);
    const config = loaded.find((item) => item.plugin === name)?.config;
    const [app] = config ? pluginApps(config) : [];

    return {
      plugin,
      title: text(name, manifest?.title ?? name),
      description: manifest?.description ? text(name, manifest.description) : '',
      icon: config?.icon ?? IconApps,
      installed,
      plan: entry,
      needsPlan,
      price: prices?.get(name) ?? null,
      foreign: madeElsewhere(manifest?.countries ?? [], country),
      opens: installed && app ? pluginBasePath(app.path) : null,
      // Without plans, a server that manages its plugins installs them all itself.
      actions: actionsOf(plugin, {
        installed,
        managed: needsPlan || (!plan.saas && plan.pluginsManaged),
        bought: Boolean(entry && prices?.has(name)),
      }),
    };
  };
};

export const usePluginList = () => useQuery(orpc.plugins.list.queryOptions());
