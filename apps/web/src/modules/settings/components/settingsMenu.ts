import { orpc } from '@erxes/core-contract/client';
import {
  type Icon,
  IconBuildingStore,
  IconCash,
  IconCode,
  IconCreditCard,
  IconDatabase,
  IconMail,
  IconPlugConnected,
  IconSettings,
  IconShieldCheck,
  IconSparkles,
  IconTrash,
  IconUserCircle,
  IconUsersGroup,
  IconWorldWww,
} from '@tabler/icons-react';
import { skipToken, useQuery } from '@tanstack/react-query';
import type { Crumb } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { useCan } from '~/modules/auth/session';
import { useBillingEnabled } from '~/modules/extensions/useExtensionSlots';
import { usePlan } from '~/modules/plan/usePlan';
import { useSupportAvailable } from '~/modules/plan/useSupportAvailable';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { useMayOpenIntegrations } from '../integrations/useMayOpenIntegrations';

const PAGES = paths.settings;

export interface SettingsTab {
  name: string;
  to: string;
}

/** Settings that belong together: one link in the menu, a tab for each page the member may open. */
export interface SettingsPage {
  key: string;
  name: string;
  icon: Icon;
  to: string;
  tabs: SettingsTab[];
}

interface SettingsGroup {
  key: string;
  name: string;
  pages: SettingsPage[];
}

/** A page or tab, or false where the member or this server has none. */
type Maybe<T> = T | false;

const useWords = () => useTranslation('common', { keyPrefix: 'settings-menu' }).t;

/** The united page over the tabs the member may open, linking to the first; none, no page. */
const united = (
  page: Pick<SettingsPage, 'key' | 'name' | 'icon'>,
  entries: Maybe<SettingsTab>[],
): Maybe<SettingsPage> => {
  const tabs = entries.filter((entry) => entry !== false);
  const [first] = tabs;

  return first ? { ...page, to: first.to, tabs } : false;
};

/** A page of its own, with no tabs. */
const single = (page: Omit<SettingsPage, 'tabs'>): SettingsPage => ({ ...page, tabs: [] });

/** The signed-in member's own; someone with an account of their own has these on Profile. */
const useProfilePage = (): Maybe<SettingsPage> => {
  const t = useWords();

  if (useWorkspaces()?.personal) return false;

  return united({ key: 'profile', name: t('profile'), icon: IconUserCircle }, [
    { name: t('profile'), to: PAGES.profile },
    { name: t('security'), to: PAGES.security },
    { name: t('notifications'), to: PAGES.notifications },
    { name: t('appearance'), to: PAGES.appearance },
  ]);
};

const useGeneralPage = (): Maybe<SettingsPage> => {
  const t = useWords();
  const plan = usePlan().data;
  const supported = useSupportAvailable();

  return united({ key: 'general', name: t('general'), icon: IconSettings }, [
    { name: t('details'), to: PAGES.general },
    { name: t('file-upload'), to: PAGES.fileUpload },
    plan?.saas === false && { name: t('license'), to: PAGES.license },
    supported && { name: t('support-access'), to: PAGES.supportAccess },
  ]);
};

const useTeamPage = (): Maybe<SettingsPage> => {
  const t = useWords();
  const can = useCan();

  return united({ key: 'team', name: t('team'), icon: IconUsersGroup }, [
    can('team.view') && { name: t('members'), to: PAGES.teamMembers },
    { name: t('roles'), to: PAGES.roles },
    { name: t('structure'), to: PAGES.structure },
    can('chat.manage') && { name: t('chat'), to: PAGES.chat },
  ]);
};

/** Whether eBarimt is set up, so there are receipts to list. */
const useSendsReceipts = () => {
  const views = useCan()('ebarimt.view');

  const configs = useQuery(
    orpc.ebarimt.configs.queryOptions({ input: views ? undefined : skipToken }),
  );

  return views && Boolean(configs.data?.data.length);
};

/** The money the workspace takes, and what goes with it. */
const usePaymentsPage = (): Maybe<SettingsPage> => {
  const t = useWords();
  const can = useCan();
  const manages = can('payments.manage');
  const receipts = useSendsReceipts();

  return united({ key: 'payments', name: t('payments'), icon: IconCash }, [
    manages && { name: t('gateways'), to: PAGES.payments },
    manages && { name: t('invoices'), to: PAGES.invoices },
    receipts && { name: t('receipts'), to: PAGES.receipts },
    { name: t('exchange-rates'), to: PAGES.exchangeRates },
    can('loyalty.view') && { name: t('loyalty-programs'), to: PAGES.loyaltyPrograms },
  ]);
};

const useWorkspacePages = (): Maybe<SettingsPage>[] => {
  const t = useWords();
  const billing = useBillingEnabled();

  return [
    useGeneralPage(),
    useTeamPage(),
    usePaymentsPage(),
    billing &&
      single({ key: 'billing', name: t('billing'), icon: IconCreditCard, to: PAGES.billing }),
    single({
      key: 'marketplace',
      name: t('marketplace'),
      icon: IconBuildingStore,
      to: paths.marketplace.root,
    }),
  ];
};

/** What the workspace reaches its customers and other services through. */
const useChannelPages = (): Maybe<SettingsPage>[] => {
  const t = useWords();
  const can = useCan();
  const mayOpenIntegrations = useMayOpenIntegrations();

  const integrations =
    mayOpenIntegrations &&
    united({ key: 'integrations', name: t('integrations'), icon: IconPlugConnected }, [
      { name: t('connected'), to: PAGES.connectedIntegrations },
      { name: t('browse'), to: PAGES.browseIntegrations },
    ]);

  return [
    // Its address without a tab opens what is connected, or the catalog while nothing is.
    integrations && { ...integrations, to: PAGES.integrations },
    can('integrations.manage') &&
      united({ key: 'email', name: t('email'), icon: IconMail }, [
        { name: t('email-overview'), to: PAGES.email },
        { name: t('email-settings'), to: PAGES.emailTab('settings') },
        { name: t('email-activity'), to: PAGES.emailTab('activity') },
        { name: t('email-addresses'), to: PAGES.emailTab('addresses') },
        { name: t('email-limits'), to: PAGES.emailTab('limits') },
      ]),
    can('contacts.view') &&
      single({ key: 'portals', name: t('portals'), icon: IconWorldWww, to: PAGES.portals }),
  ];
};

const useAiPage = (): Maybe<SettingsPage> => {
  const t = useWords();
  const can = useCan();
  const personal = useWorkspaces()?.personal === true;
  const manages = can('assistant.manage');
  const chats = can('assistant.chat');
  // With an account of their own, a member's memory, skills and look are on Profile.
  const own = chats && !personal;

  return united({ key: 'ai', name: t('ai'), icon: IconSparkles }, [
    manages && { name: t('assistant-model'), to: PAGES.assistantModel },
    chats &&
      (!personal || manages) && {
        name: t('assistant-connectors'),
        to: PAGES.assistantConnectors,
      },
    own && { name: t('assistant-memory'), to: PAGES.assistantMemory },
    own && { name: t('assistant-skills'), to: PAGES.assistantSkills },
    own && { name: t('assistant-look'), to: PAGES.assistantLook },
  ]);
};

const useDeveloperPage = (): Maybe<SettingsPage> => {
  const t = useWords();
  const can = useCan();

  return united({ key: 'developer', name: t('developer'), icon: IconCode }, [
    { name: t('api-keys'), to: PAGES.apiKeys },
    { name: t('mcp'), to: PAGES.mcp },
    can('webhooks.manage') && { name: t('webhooks'), to: PAGES.webhooks },
    can('events.view') && { name: t('event-delivery'), to: PAGES.eventDelivery },
    { name: t('api-reference'), to: PAGES.apiReference },
  ]);
};

const useSystemPages = (): Maybe<SettingsPage>[] => {
  const t = useWords();
  const can = useCan();

  return [
    useAiPage(),
    can('properties.manage') &&
      united({ key: 'data-model', name: t('data-model'), icon: IconDatabase }, [
        { name: t('data-objects'), to: PAGES.dataObjects },
        { name: t('data-fields'), to: PAGES.dataFields },
        { name: t('data-plugins'), to: PAGES.dataPlugins },
      ]),
    useDeveloperPage(),
    can('audit.view') &&
      single({ key: 'audit-log', name: t('audit-log'), icon: IconShieldCheck, to: PAGES.auditLog }),
    can('contacts.delete') &&
      single({ key: 'recycle-bin', name: t('recycle-bin'), icon: IconTrash, to: PAGES.recycleBin }),
  ];
};

/** The menu: the pages the member may open, by what they are about; a group with none is left out. */
export const useSettingsGroups = (): SettingsGroup[] => {
  const t = useWords();

  const groups: { key: string; name: string; entries: Maybe<SettingsPage>[] }[] = [
    { key: 'account', name: t('account'), entries: [useProfilePage()] },
    { key: 'workspace', name: t('workspace'), entries: useWorkspacePages() },
    { key: 'channels', name: t('channels'), entries: useChannelPages() },
    { key: 'system', name: t('system'), entries: useSystemPages() },
  ];

  return groups.flatMap(({ key, name, entries }) => {
    const pages = entries.filter((entry) => entry !== false);

    return pages.length ? [{ key, name, pages }] : [];
  });
};

const pathOf = (to: string) => to.split('?')[0] ?? to;

/** Whether `pathname` is the page at `to` or one below it. */
export const isUnder = (pathname: string, to: string) =>
  pathname === pathOf(to) || pathname.startsWith(`${pathOf(to)}/`);

/** Whether `pathname` is this page, one of its tabs, or a page under one of them. */
const isOnPage = ({ to, tabs }: Pick<SettingsPage, 'to' | 'tabs'>, pathname: string) =>
  [to, ...tabs.map((tab) => tab.to)].some((address) => isUnder(pathname, address));

const tabOf = (query?: string) => new URLSearchParams(query).get('tab');

/**
 * The tab an address opens: the deepest one it is under. Tabs that differ only by `?tab=` go by
 * it; without one it is the tab whose address names none.
 */
export const openTab = (
  tabs: SettingsTab[],
  { pathname, search }: { pathname: string; search: string },
) => {
  const under = tabs.filter(({ to }) => isUnder(pathname, to));
  const depth = Math.max(...under.map(({ to }) => pathOf(to).length));
  const deepest = under.filter(({ to }) => pathOf(to).length === depth);
  const asked = tabOf(search);

  return (
    deepest.find(({ to }) => tabOf(to.split('?')[1]) === asked) ??
    deepest.find(({ to }) => tabOf(to.split('?')[1]) === null)
  );
};

/** One of the menu's pages by its key; none while the member may open none of it. */
export const useSettingsPage = (key: string) =>
  useSettingsGroups()
    .flatMap(({ pages }) => pages)
    .find((page) => page.key === key);

/** The menu's page the address is on; none under a plugin's link or outside the menu. */
export const useOpenSettingsPage = () => {
  const { pathname } = useLocation();

  return useSettingsGroups()
    .flatMap(({ pages }) => pages)
    .find((page) => isOnPage(page, pathname));
};

/** The first crumb of a page under one of the menu's (a programme, a key): the menu's page. */
export const useSettingsCrumbs = (key: string): Crumb[] => {
  const page = useSettingsPage(key);

  return page ? [{ label: page.name, to: page.to, icon: page.icon }] : [];
};
