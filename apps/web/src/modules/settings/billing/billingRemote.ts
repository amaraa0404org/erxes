import { loadRemote, registerRemotes } from '@module-federation/enhanced/runtime';
import type { ComponentType } from 'react';

/** What core hands billing-ui's page: the organisation and a client bound to it. */
interface BillingSettingsProps {
  organizationId: string;
  /** Runs one billing operation for `organizationId` through core (`workspaces.billing`). */
  client: (operation: string, input: Record<string, unknown>) => Promise<unknown>;
  /** The plan changed: core refreshes what it shows from it. */
  onPlanChanged: () => void;
}

/** billing-ui's remote: a trusted first-party remote, not a plugin, so no discovery or config. */
const BILLING_REMOTE = 'billing_ui';

let registered: string | null = null;
let pending: Promise<ComponentType<BillingSettingsProps>> | null = null;

const load = async (entry: string | undefined) => {
  if (!entry) throw new Error('Billing isn’t set up on this server (PUBLIC_BILLING_UI_URL).');

  if (registered !== entry) {
    registerRemotes([{ name: BILLING_REMOTE, entry }], { force: registered !== null });
    registered = entry;
  }

  const exports = await loadRemote<{ default?: ComponentType<BillingSettingsProps> }>(
    `${BILLING_REMOTE}/BillingSettings`,
  );

  const component = exports?.default;

  if (typeof component !== 'function' && typeof component !== 'object') {
    throw new Error(`${BILLING_REMOTE}/BillingSettings has no default export`);
  }

  return component;
};

/**
 * billing-ui's `BillingSettings`, loaded once from `entry` (`PUBLIC_BILLING_UI_URL`, its
 * `mf-manifest.json`). A failed load isn't kept, so trying again fetches it again.
 */
export const loadBillingSettings = (entry = import.meta.env.PUBLIC_BILLING_UI_URL) => {
  pending ??= load(entry).catch((error: unknown) => {
    pending = null;

    throw error;
  });

  return pending;
};
