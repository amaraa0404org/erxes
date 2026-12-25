import {
  type Icon,
  IconBuildingStore,
  IconAward,
  IconBellCog,
  IconBox,
  IconBrain,
  IconCash,
  IconCertificate,
  IconCloudUpload,
  IconColumns,
  IconCreditCard,
  IconCurrencyDollar,
  IconHierarchy2,
  IconKey,
  IconLayoutDashboard,
  IconLifebuoy,
  IconLock,
  IconMail,
  IconMessages,
  IconMoodSmile,
  IconPlug,
  IconPlugConnected,
  IconSend,
  IconSettings,
  IconShieldCheck,
  IconShieldHalf,
  IconSourceCode,
  IconSparkles,
  IconTrash,
  IconUserCircle,
  IconUsersGroup,
  IconWebhook,
  IconWorldWww,
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import { useCan } from '~/modules/auth/session';
import { usePlan } from '~/modules/plan/usePlan';
import { useSupportAvailable } from '~/modules/plan/useSupportAvailable';
import { useBillingEnabled } from '~/modules/extensions/useExtensionSlots';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { useMayOpenIntegrations } from '../integrations/useMayOpenIntegrations';

const PAGES = paths.settings;

interface SettingsLink {
  name: string;
  to: string;
  icon: Icon;
}

export interface SettingsGroup {
  key: string;
  name: string;
  links: SettingsLink[];
}

/** A link, or false where the member or this server has no such page. */
type Entry = SettingsLink | false;

const useWords = () => useTranslation('common', { keyPrefix: 'sidebar' }).t;

/** The signed-in member's own; someone with an account of their own has these on Profile. */
const useAccountGroup = (): Entry[] => {
  const t = useWords();
  const can = useCan();

  if (useWorkspaces()?.personal) return [];

  return [
    { name: t('profile'), to: PAGES.profile, icon: IconUserCircle },
    { name: t('security'), to: PAGES.security, icon: IconLock },
    { name: t('notifications'), to: PAGES.notifications, icon: IconBellCog },
    { name: t('appearance'), to: PAGES.appearance, icon: IconLayoutDashboard },
    can('assistant.chat') && {
      name: t('assistant-look'),
      to: PAGES.assistantLook,
      icon: IconMoodSmile,
    },
  ];
};

const useWorkspaceGroup = (): Entry[] => {
  const t = useWords();

  const plan = usePlan().data;
  const billing = useBillingEnabled();
  const supported = useSupportAvailable();

  return [
    { name: t('general'), to: PAGES.general, icon: IconSettings },
    { name: t('marketplace'), to: paths.marketplace.root, icon: IconBuildingStore },
    billing && { name: t('billing'), to: PAGES.billing, icon: IconCreditCard },
    plan?.saas === false && {
      name: t('license'),
      to: PAGES.license,
      icon: IconCertificate,
    },
    { name: t('exchange-rates'), to: PAGES.exchangeRates, icon: IconCurrencyDollar },
    { name: t('file-upload'), to: PAGES.fileUpload, icon: IconCloudUpload },
    supported && {
      name: t('support-access'),
      to: PAGES.supportAccess,
      icon: IconLifebuoy,
    },
  ];
};

const usePeopleGroup = (): Entry[] => {
  const t = useWords();
  const can = useCan();

  return [
    { name: t('team-member'), to: PAGES.teamMembers, icon: IconUsersGroup },
    { name: t('roles'), to: PAGES.roles, icon: IconShieldHalf },
    { name: t('structure'), to: PAGES.structure, icon: IconHierarchy2 },
    can('audit.view') && { name: t('audit-log'), to: PAGES.auditLog, icon: IconShieldCheck },
  ];
};

/** What the workspace talks to its customers and takes their money through. */
const useChannelsGroup = (): Entry[] => {
  const t = useWords();
  const can = useCan();
  const mayOpenIntegrations = useMayOpenIntegrations();

  return [
    mayOpenIntegrations && {
      name: t('integrations'),
      to: PAGES.integrations,
      icon: IconPlugConnected,
    },
    can('integrations.manage') && { name: t('email-sending'), to: PAGES.email, icon: IconMail },
    can('chat.manage') && { name: t('chat'), to: PAGES.chat, icon: IconMessages },
    can('contacts.view') && { name: t('portals'), to: PAGES.portals, icon: IconWorldWww },
    can('payments.manage') && { name: t('payments'), to: PAGES.payments, icon: IconCash },
    can('loyalty.view') && {
      name: t('loyalty-programs'),
      to: PAGES.loyaltyPrograms,
      icon: IconAward,
    },
  ];
};

const useAiGroup = (): Entry[] => {
  const t = useWords();
  const can = useCan();
  const mayOpenIntegrations = useMayOpenIntegrations();
  const plan = usePlan().data;
  const personal = useWorkspaces()?.personal === true;
  const manages = can('assistant.manage');

  return [
    manages && { name: t('assistant-model'), to: PAGES.assistantModel, icon: IconSparkles },
    manages &&
      mayOpenIntegrations &&
      plan?.aiLocked === false && {
        name: t('ai-providers'),
        to: PAGES.aiIntegrations,
        icon: IconBrain,
      },
    can('assistant.chat') &&
      !personal && { name: t('assistant-memory'), to: PAGES.assistantMemory, icon: IconBrain },
    can('assistant.chat') &&
      (!personal || manages) && {
        name: t('assistant-connectors'),
        to: PAGES.assistantConnectors,
        icon: IconPlug,
      },
  ];
};

const useDataGroup = (): Entry[] => {
  const t = useWords();
  const can = useCan();
  const manages = can('properties.manage');

  return [
    manages && { name: t('data-objects'), to: PAGES.dataObjects, icon: IconBox },
    manages && { name: t('data-fields'), to: PAGES.dataFields, icon: IconColumns },
    manages && { name: t('data-plugins'), to: PAGES.dataPlugins, icon: IconPlug },
    can('contacts.delete') && { name: t('recycle-bin'), to: PAGES.recycleBin, icon: IconTrash },
  ];
};

const useDeveloperGroup = (): Entry[] => {
  const t = useWords();
  const can = useCan();

  return [
    { name: t('api-reference'), to: PAGES.apiReference, icon: IconSourceCode },
    { name: t('api-keys'), to: PAGES.apiKeys, icon: IconKey },
    { name: t('mcp'), to: PAGES.mcp, icon: IconPlug },
    can('webhooks.manage') && { name: t('webhooks'), to: PAGES.webhooks, icon: IconWebhook },
    can('events.view') && { name: t('event-delivery'), to: PAGES.eventDelivery, icon: IconSend },
  ];
};

/** The settings pages the member may open, by what they are about; a group with none is left out. */
export const useSettingsGroups = (): SettingsGroup[] => {
  const t = useWords();

  const groups: { key: string; name: string; entries: Entry[] }[] = [
    { key: 'account', name: t('account'), entries: useAccountGroup() },
    { key: 'workspace', name: t('workspace'), entries: useWorkspaceGroup() },
    { key: 'people', name: t('people'), entries: usePeopleGroup() },
    { key: 'channels', name: t('channels'), entries: useChannelsGroup() },
    { key: 'ai', name: t('ai'), entries: useAiGroup() },
    { key: 'data', name: t('data'), entries: useDataGroup() },
    { key: 'developer', name: t('developer'), entries: useDeveloperGroup() },
  ];

  return groups.flatMap(({ key, name, entries }) => {
    const links = entries.filter((entry) => entry !== false);

    return links.length ? [{ key, name, links }] : [];
  });
};
