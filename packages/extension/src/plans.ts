import type { Workspace } from './workspaces';

/** One plugin a workspace has: what it pays for and whether that still holds. */
export interface PlanPlugin {
  /** The plugin's name: `sales`. */
  code: string;
  tier: 'free' | 'starter' | 'plus' | 'pro';
  /** `past_due` while a payment is retried, `canceling` until `endsAt`. */
  status: 'active' | 'past_due' | 'canceling';
  endsAt?: string | null;
}

/** What a workspace has now. */
export interface Plan {
  plugins: PlanPlugin[];
  /** A code for each bundle bought, twice when bought twice. */
  bundles?: string[];
}

/**
 * Decides which plugins each workspace has. Core keeps the last answer, so a source that fails
 * locks nobody out. A server without one gives every workspace every plugin.
 */
export interface Plans {
  /** Read when a workspace is used, a minute later at the earliest, and for all of them hourly. */
  read: (workspace: Workspace) => Promise<Plan>;
  /** Days a plugin that left the plan stays readable before it turns off: 7 by default. */
  graceDays?: number;
  /** What each plugin costs a month at least, for its card on the Marketplace. Kept a few minutes. */
  prices?: () => Promise<PluginPrice[]>;
}

export interface PluginPrice {
  /** The plugin's name: `sales`. */
  code: string;
  /** 19 for $19. */
  amount: number;
  /** ISO 4217: `USD`. */
  currency: string;
}
