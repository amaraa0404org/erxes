import type { Plan, PlanPlugin, Workspace } from '@erxes/extension';
import { afterAll } from 'vite-plus/test';
import { useExtensions } from '~/extensions/extensions';

/** A plugin in a plan. */
export const planned = (
  code: string,
  tier: PlanPlugin['tier'] = 'plus',
  status: PlanPlugin['status'] = 'active',
): PlanPlugin => ({ code, tier, status });

/**
 * An extension that decides plans, as billing does. `start()` turns it on; every workspace then
 * has what `sells()` said last, and none can be read after `fails()`. Off again after the file.
 */
export const usePlanSource = () => {
  let plan: Plan | null = { plugins: [] };
  const read: Workspace[] = [];

  afterAll(() => useExtensions([]));

  return {
    read,
    sells: (...plugins: PlanPlugin[]) => {
      plan = { plugins };
    },
    sellsBundles: (bundles: string[], ...plugins: PlanPlugin[]) => {
      plan = { plugins, bundles };
    },
    fails: () => {
      plan = null;
    },
    start: (graceDays?: number) =>
      useExtensions([
        {
          name: 'plans',
          plans: {
            graceDays,
            read: async (workspace) => {
              read.push(workspace);

              if (!plan) throw new Error('billing is down');

              return plan;
            },
          },
        },
      ]),
  };
};
