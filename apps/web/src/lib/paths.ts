import type { ViewRecordType } from '@erxes/core-contract';
import { SIGN_IN_PATH } from '@erxes/core-contract/workspacePaths';
import type { ChatAgentRef } from '~/modules/assistant/assistantState';

/*
 * Every address in core. Links, redirects and navigate() take them from here; the route files
 * declare the same addresses as nested segments. core/no-string-link bans written-out ones.
 */

const id = (value: string) => encodeURIComponent(value);

const contactSettings = '/contacts/settings';
const productSettings = '/products/settings';

export const paths = {
  home: '/',
  signIn: SIGN_IN_PATH,
  personal: {
    root: '/profile',
    notifications: '/profile/notifications',
    workspaces: '/profile/workspaces',
    preferences: '/profile/preferences',
    security: '/profile/security',
    integrations: '/profile/integrations',
    assistant: '/profile/assistant',
    assistantThread: (threadId: string) => `/profile/assistant?thread=${id(threadId)}`,
    notes: '/profile/memory',
  },
  /** Allowing an app to sign in as the member: core's OAuth sends the browser here. */
  connect: '/connect',
  welcome: '/welcome',
  resetPassword: '/reset-password',
  acceptInvitation: '/accept-invitation',
  confirmReplyTo: '/confirm-reply-to',
  /** A plugin's (or core app's) first page: `config.path` without slashes. */
  app: (path: string) => `/${path}`,
  /** A page of a plugin whose screens run in a closed frame. */
  appPage: (plugin: string, page: string) => `/${plugin}/${page}`,
  notifications: '/notifications',
  /** Plugins, and what a plan costs where an extension sells them. */
  marketplace: {
    root: '/marketplace',
    plugin: (name: string) => `/marketplace?plugin=${id(name)}`,
  },
  /** An extension's page about the whole server. */
  server: '/server',
  serverPage: (extension: string, page: string) => `/server/${id(extension)}/${id(page)}`,
  assistant: '/assistant',
  assistantThread: (threadId: string) => `/assistant?thread=${id(threadId)}`,
  /** The live session of a temporary sub-agent a chat started. */
  assistantSubagent: (threadId: string, conversationId: number) =>
    `/assistant?thread=${id(threadId)}&sub=${conversationId}`,
  /** A blank chat with a plugin's agent about one of the plugin's instances. */
  assistantAgent: (agent: ChatAgentRef) =>
    `/assistant?agent=${id(`${agent.plugin}.${agent.agentKey}`)}&instance=${id(agent.instance)}`,
  notificationSource: (source: string) => `/notifications/${id(source)}`,
  /** The inbox at `page` (in a workspace, or Profile's) showing `workspace`, or one inbox in it. */
  notificationsOf: (page: string, workspace: string, source?: string) =>
    `${page}?workspace=${id(workspace)}${source ? `&source=${id(source)}` : ''}`,
  /** A channel of the team's chat on its own page, with one of its threads open beside it. */
  channel: (channelId: string, threadId: string | null = null) =>
    `/channels/${id(channelId)}${threadId ? `?thread=${id(threadId)}` : ''}`,
  /** AI employees: each opens from Home's rail, which lists them. */
  aiTeam: {
    new: '/ai-team/new',
    of: (agentId: string) => `/ai-team/${id(agentId)}`,
    tab: (agentId: string, tab: string) => `/ai-team/${id(agentId)}?tab=${id(tab)}`,
  },
  contacts: {
    customers: '/contacts/customers',
    customer: (customerId: string) => `/contacts/customers/${id(customerId)}`,
    leads: '/contacts/leads',
    lead: (customerId: string) => `/contacts/leads/${id(customerId)}`,
    companyLeads: '/contacts/leads/companies',
    companyLead: (companyId: string) => `/contacts/leads/companies/${id(companyId)}`,
    insights: '/contacts/leads/insights',
    companies: '/contacts/companies',
    company: (companyId: string) => `/contacts/companies/${id(companyId)}`,
    settings: contactSettings,
    tags: `${contactSettings}/tags`,
    leadStages: `${contactSettings}/lead-stages`,
    importExport: `${contactSettings}/import-export`,
    importOrExport: (transferId: string) => `${contactSettings}/import-export/${id(transferId)}`,
  },
  products: {
    list: '/products',
    product: (productId: string) => `/products/${id(productId)}`,
    lots: '/products/lots',
    settings: productSettings,
    categories: `${productSettings}/categories`,
    tags: `${productSettings}/tags`,
    labels: `${productSettings}/labels`,
  },
  automations: {
    list: '/automations',
    automation: (automationId: string) => `/automations/${id(automationId)}`,
  },
  broadcasts: {
    list: '/broadcasts',
    broadcast: (broadcastId: string) => `/broadcasts/${id(broadcastId)}`,
    suppressions: '/broadcasts/suppressions',
    templates: '/broadcasts/templates',
    template: (templateId: string) => `/broadcasts/templates/${id(templateId)}`,
  },
  reports: {
    list: '/reports',
    leads: '/reports/leads',
  },
  /** Custom objects' records: `/objects/<key>`, a record at `/objects/<key>/<id>`. */
  objects: {
    root: '/objects',
    list: (objectKey: string) => `/objects/${id(objectKey)}`,
    record: (objectKey: string, recordId: string) => `/objects/${id(objectKey)}/${id(recordId)}`,
  },
  settings: {
    root: '/settings',
    general: '/settings/general',
    teamMembers: '/settings/team-members',
    teamMember: (userId: string) => `/settings/team-members/${id(userId)}`,
    roles: '/settings/roles',
    role: (roleKey: string) => `/settings/roles/${id(roleKey)}`,
    roleNew: '/settings/roles/new',
    structure: '/settings/structure',
    exchangeRates: '/settings/exchange-rates',
    fileUpload: '/settings/file-upload',
    /** Drawn by the extension that bills workspaces, where there is one. */
    billing: '/settings/billing',
    license: '/settings/license',
    supportAccess: '/settings/support-access',
    recycleBin: '/settings/recycle-bin',
    /** Payments' first tab: the gateways. */
    payments: '/settings/payments',
    gateway: (key: string) => `/settings/payments/gateways/${id(key)}`,
    invoices: '/settings/payments/invoices',
    /** The eBarimt receipts sent. */
    receipts: '/settings/payments/receipts',
    loyaltyPrograms: '/settings/loyalty-programs',
    loyaltyProgramNew: '/settings/loyalty-programs/new',
    loyaltyProgramOf: (programId: string) => `/settings/loyalty-programs/${id(programId)}`,
    chat: '/settings/chat',
    integrations: '/settings/integrations',
    integration: (key: string) => `/settings/integrations/${id(key)}`,
    integrationTab: (key: string, tab: string) =>
      `/settings/integrations/${id(key)}?tab=${id(tab)}`,
    connectedIntegrations: '/settings/integrations?tab=connected',
    browseIntegrations: '/settings/integrations?tab=browse',
    aiIntegrations: '/settings/integrations?tab=browse&category=ai',
    mailIntegrations: '/settings/integrations?tab=browse&category=email',
    integrationConnection: (connectionId: string) =>
      `/settings/integrations/connections/${id(connectionId)}`,
    email: '/settings/email',
    emailTab: (tab: string) => `/settings/email?tab=${id(tab)}`,
    webhooks: '/settings/webhooks',
    portals: '/settings/portals',
    portalOf: (portalId: string) => `/settings/portals/${id(portalId)}`,
    auditLog: '/settings/audit-log',
    eventDelivery: '/settings/event-delivery',
    apiReference: '/settings/api-reference',
    /** One API's reference: core's `member` or `customer`, or a plugin's name and audience. */
    apiReferenceOf: (api: string, audience?: string) =>
      `/settings/api-reference/${id(api)}${audience ? `/${id(audience)}` : ''}`,
    apiKeys: '/settings/api-keys',
    mcp: '/settings/mcp',
    portalKeys: '/settings/api-keys?tab=portal',
    pluginKeys: '/settings/api-keys?tab=plugins',
    apiKeyNew: '/settings/api-keys/new',
    oauthApps: '/settings/api-keys?tab=apps',
    oauthAppNew: '/settings/api-keys/new?type=oauth',
    /** A new key for the plugin's agents to act by. */
    apiKeyNewFor: (plugin: string) => `/settings/api-keys/new?plugin=${id(plugin)}`,
    apiKeyOf: (keyId: string) => `/settings/api-keys/${id(keyId)}`,
    profile: '/settings/profile',
    security: '/settings/security',
    notifications: '/settings/notifications',
    appearance: '/settings/appearance',
    assistantModel: '/settings/assistant-model',
    assistantLook: '/settings/assistant-look',
    assistantConnectors: '/settings/assistant-connectors',
    assistantMemory: '/settings/assistant-memory',
    assistantSkills: '/settings/assistant-skills',
    /** Data model: custom objects, the fields of each record type, connected plugins. */
    dataModel: '/settings/data-model',
    dataObjects: '/settings/data-model/objects',
    dataFields: '/settings/data-model/fields',
    dataFieldsOf: (recordType: string) => `/settings/data-model/fields/${id(recordType)}`,
    dataPlugins: '/settings/data-model/plugins',
  },
} as const;

/** The list each saved view opens on. */
export const LIST_PATHS = {
  customer: paths.contacts.customers,
  company: paths.contacts.companies,
  lead: paths.contacts.leads,
  company_lead: paths.contacts.companyLeads,
  product: paths.products.list,
  ebarimt_receipt: paths.settings.receipts,
} satisfies Record<ViewRecordType, string>;
