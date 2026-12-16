import { workspaceOrgId } from '@erxes/core-contract/client';
import { stored } from 'erxes-ui';
import { useAtom } from 'jotai';
import { z } from 'zod';
import type { WorkspaceState } from '~/modules/workspaces/workspaces';

/** An open tab: an app in the organisation it was opened in. */
const TabEntry = z.object({
  orgId: z.string(),
  appId: z.string(),
  /** Shown while the tab's organisation is another than the page's, whose apps aren't loaded. */
  label: z.string().max(120),
  /** The app's first path segment, where it opens the first time. */
  appPath: z.string().max(120),
});

export type TabEntry = z.infer<typeof TabEntry>;

/** An app path inside an organisation: never another site or another organisation's prefix. */
const AppPath = z
  .string()
  .max(2000)
  .regex(/^\/(?![/\\]|o\/)/);

const PersonalTabs = z.object({
  /** Whose tabs these are: the session's home organisation and member. */
  owner: z.string(),
  tabs: z.array(TabEntry),
  /** Where each app was last, by organisation, so switching back returns there. */
  last: z.record(z.string(), z.record(z.string(), AppPath)),
});

export type PersonalTabs = z.infer<typeof PersonalTabs>;

const EMPTY: PersonalTabs = { owner: '', tabs: [], last: {} };

/**
 * The person's open tabs, kept for the account (`erxes:account:`), not for one organisation, so
 * they stay open when the workspace changes. Each tab names its organisation. Only the owner
 * reads them: another person signing in on this browser starts with none.
 */
const personalTabsState = stored({
  key: 'erxes:account:tabs',
  schema: PersonalTabs,
  initial: EMPTY,
});

/** Who owns tabs in this session: its home organisation and member; '' when core didn't say. */
export const tabOwnerOf = (state: WorkspaceState | null) => {
  if (!state) return '';

  const home = state.organizations.find(({ orgId }) => orgId === state.homeOrgId);

  return home ? JSON.stringify([home.orgId, home.userId]) : '';
};

/** This page's organisation, as tabs record it. */
const hereOf = (state: WorkspaceState | null) => state?.current?.orgId ?? workspaceOrgId ?? '';

/**
 * The tabs `owner` may still open: in this page's organisation (`here`) or in another the
 * session verified (`allowed`). Anyone else's tabs read as none.
 */
export const revalidateTabs = (
  value: PersonalTabs,
  { owner, here, allowed }: { owner: string; here: string; allowed: Set<string> | null },
): PersonalTabs => {
  if (value.owner !== owner) return { ...EMPTY, owner };

  const keeps = (orgId: string) => orgId === here || (allowed?.has(orgId) ?? false);
  const tabs = value.tabs.filter(({ orgId }) => keeps(orgId));
  const last = Object.entries(value.last).filter(([orgId]) => keeps(orgId));

  // The same value when nothing went, so a write that changes nothing stores nothing.
  if (tabs.length === value.tabs.length && last.length === Object.keys(value.last).length) {
    return value;
  }

  return { owner, tabs, last: Object.fromEntries(last) };
};

/** A tab's id in the bar: the app's own in this page's organisation, app and organisation elsewhere. */
export const tabIdOf = (entry: Pick<TabEntry, 'orgId' | 'appId'>, here: string) =>
  entry.orgId === here ? entry.appId : `${entry.appId}@${entry.orgId}`;

/** The organisations the session verified, when linked organisations are on. */
const allowedOf = (state: WorkspaceState | null) =>
  state?.enabled ? new Set(state.organizations.map(({ orgId }) => orgId)) : null;

/**
 * The person's tabs as this page may use them (`revalidateTabs`), and a setter that writes back
 * through the same check, so a tab of an organisation the session lost never comes back.
 */
export const usePersonalTabs = (state: WorkspaceState | null) => {
  const [raw, setRaw] = useAtom(personalTabsState);
  const scope = { owner: tabOwnerOf(state), here: hereOf(state), allowed: allowedOf(state) };
  const value = revalidateTabs(raw, scope);

  // Every write stores the checked value, so what the session lost leaves the browser too.
  const update = (change: (value: PersonalTabs) => PersonalTabs) =>
    setRaw((previous) => change(revalidateTabs(previous, scope)));

  return { value, here: scope.here, update };
};
