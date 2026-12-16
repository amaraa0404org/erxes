import { CONNECTION_CONTENT_TYPE } from 'erxes-ui';
import { Navigate, Route, Routes } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { lazyNamed } from '~/lib/lazyNamed';
import { NotFoundPage } from '~/modules/app/NotFoundPage';
import { usePlan } from '~/modules/saas/usePlan';
import { useBillingEnabled } from '~/modules/workspaces/workspaces';
import { RecordPage } from '~/modules/side-panel/RecordPage';
import { AuditLogPage } from './audit-log/AuditLogPage';
import { EventDeliveryPage } from './event-delivery/EventDeliveryPage';
import { FileUploadSettingsPage } from './file-upload/FileUploadSettingsPage';
import { GeneralSettingsPage } from './general/GeneralSettingsPage';
import { PluginsSettingsPage } from './plugins/PluginsSettingsPage';
import { RolesSettingsPage } from './roles/RolesSettingsPage';
import { WebhooksSettingsPage } from './webhooks/WebhooksSettingsPage';
import { LicensePage } from './license/LicensePage';
import { PlanPage } from './plan/PlanPage';
import { RecycleBinPage } from './recycle-bin/RecycleBinPage';
import { SettingsLayout } from './SettingsLayout';

// Personal settings move to Profile in multi-workspace mode. Load legacy screens only on demand.
const AppearanceSettingsPage = lazyNamed(
  () => import('./appearance/AppearanceSettingsPage'),
  'AppearanceSettingsPage',
);

const NotificationSettingsPage = lazyNamed(
  () => import('./notifications/NotificationSettingsPage'),
  'NotificationSettingsPage',
);

const ProfileSettingsPage = lazyNamed(
  () => import('./profile/ProfileSettingsPage'),
  'ProfileSettingsPage',
);

const SecuritySettingsPage = lazyNamed(
  () => import('./profile/SecuritySettingsPage'),
  'SecuritySettingsPage',
);

const TeamMemberSettingsRoutes = lazyNamed(
  () => import('./team-members/TeamMemberSettingsRoutes'),
  'TeamMemberSettingsRoutes',
);

const DataModelRoutes = lazyNamed(
  () => import('~/modules/dataExtensions/settings/DataModelRoutes'),
  'DataModelRoutes',
);

const AssistantModelPage = lazyNamed(
  () => import('./assistant/AssistantModelPage'),
  'AssistantModelPage',
);

const AssistantMemoryPage = lazyNamed(
  () => import('./assistant/AssistantMemoryPage'),
  'AssistantMemoryPage',
);

const ConnectorsPage = lazyNamed(
  () => import('./assistant/connectors/ConnectorsPage'),
  'ConnectorsPage',
);

const AssistantAppearancePage = lazyNamed(
  () => import('./assistant/AssistantAppearancePage'),
  'AssistantAppearancePage',
);

// Fetched on first visit: few members open these, so they stay out of settings' chunk.
const AgentsPage = lazyNamed(() => import('./agents/AgentsPage'), 'AgentsPage');

const NewAgentPage = lazyNamed(() => import('./agents/NewAgentPage'), 'NewAgentPage');

const AgentPage = lazyNamed(() => import('./agents/AgentPage'), 'AgentPage');

const StructurePage = lazyNamed(() => import('./structure/StructurePage'), 'StructurePage');

const SupportAccessPage = lazyNamed(
  () => import('./support-access/SupportAccessPage'),
  'SupportAccessPage',
);

const ExchangeRatesPage = lazyNamed(
  () => import('./exchange-rates/ExchangeRatesPage'),
  'ExchangeRatesPage',
);

const ApiReferencePage = lazyNamed(
  () => import('./developer/ApiReferencePage'),
  'ApiReferencePage',
);

const ApiKeysPage = lazyNamed(() => import('./developer/ApiKeysPage'), 'ApiKeysPage');

const McpPage = lazyNamed(() => import('./developer/McpPage'), 'McpPage');

const KeyEditorPage = lazyNamed(() => import('./developer/keys/KeyEditorPage'), 'KeyEditorPage');

const PaymentsSettingsPage = lazyNamed(
  () => import('./payments/PaymentsSettingsPage'),
  'PaymentsSettingsPage',
);

const IntegrationsSettingsPage = lazyNamed(
  () => import('./integrations/IntegrationsSettingsPage'),
  'IntegrationsSettingsPage',
);

const PortalsSettingsPage = lazyNamed(
  () => import('./portals/PortalsSettingsPage'),
  'PortalsSettingsPage',
);

const PortalPage = lazyNamed(() => import('./portals/PortalPage'), 'PortalPage');

const LoyaltyProgramsPage = lazyNamed(
  () => import('~/modules/loyalty/programs/ProgramsPage'),
  'ProgramsPage',
);

const LoyaltyProgramPage = lazyNamed(
  () => import('~/modules/loyalty/programs/ProgramPage'),
  'ProgramPage',
);

// billing-ui's remote loads with the page, the first time it opens.
const BillingPage = lazyNamed(() => import('./billing/BillingPage'), 'BillingPage');

const EmailSettingsPage = lazyNamed(() => import('./email/EmailSettingsPage'), 'EmailSettingsPage');

const IntegrationPage = lazyNamed(
  () => import('./integrations/IntegrationPage'),
  'IntegrationPage',
);

/** Settings › Plugins, unless the deployment installs and approves plugins itself. */
const PluginsRoute = () => {
  const plan = usePlan().data;

  if (plan?.pluginsManaged) return <Navigate to={paths.settings.general} replace />;

  return <PluginsSettingsPage />;
};

/** Settings › Plan, or Plan & billing where billing is set up: old Plan links land there. */
const PlanRoute = () =>
  useBillingEnabled() ? <Navigate to={paths.settings.billing} replace /> : <PlanPage />;

/** Settings › Plan & billing; where billing isn't set up, the plan as before. */
const BillingRoute = () =>
  useBillingEnabled() ? <BillingPage /> : <Navigate to={paths.settings.plan} replace />;

/** Everything under `/settings/*` (mount as `<Route path="settings/*" element={<SettingsRoutes />} />`). */
export const SettingsRoutes = () => (
  <Routes>
    <Route element={<SettingsLayout />}>
      <Route index element={<Navigate to={paths.settings.general} replace />} />
      <Route path="general" element={<GeneralSettingsPage />} />
      <Route path="team-members/*" element={<TeamMemberSettingsRoutes />} />
      <Route path="file-upload" element={<FileUploadSettingsPage />} />
      <Route path="audit-log" element={<AuditLogPage />} />
      <Route path="event-delivery" element={<EventDeliveryPage />} />
      <Route path="api-reference/:api?/:audience?" element={<ApiReferencePage />} />
      <Route path="api-keys" element={<ApiKeysPage />} />
      <Route path="mcp" element={<McpPage />} />
      <Route path="api-keys/new" element={<KeyEditorPage />} />
      <Route path="api-keys/:id" element={<KeyEditorPage />} />
      <Route path="plugins" element={<PluginsRoute />} />
      <Route path="roles" element={<RolesSettingsPage />} />
      <Route path="structure" element={<StructurePage />} />
      <Route path="exchange-rates" element={<ExchangeRatesPage />} />
      <Route path="webhooks" element={<WebhooksSettingsPage />} />
      <Route path="portals" element={<PortalsSettingsPage />} />
      <Route path="portals/:id" element={<PortalPage />} />
      <Route path="payments" element={<PaymentsSettingsPage />} />
      <Route path="loyalty-programs" element={<LoyaltyProgramsPage />} />
      <Route path="loyalty-programs/new" element={<LoyaltyProgramPage />} />
      <Route path="loyalty-programs/:id" element={<LoyaltyProgramPage />} />
      <Route path="email" element={<EmailSettingsPage />} />
      <Route path="integrations" element={<IntegrationsSettingsPage />} />
      <Route path="integrations/:key" element={<IntegrationPage />} />
      <Route
        path="integrations/connections/:id"
        element={<RecordPage contentType={CONNECTION_CONTENT_TYPE} />}
      />
      <Route path="recycle-bin" element={<RecycleBinPage />} />
      <Route path="plan" element={<PlanRoute />} />
      <Route path="billing" element={<BillingRoute />} />
      <Route path="license" element={<LicensePage />} />
      <Route path="support-access" element={<SupportAccessPage />} />
      <Route path="notifications" element={<NotificationSettingsPage />} />
      <Route path="appearance" element={<AppearanceSettingsPage />} />
      <Route path="profile" element={<ProfileSettingsPage />} />
      <Route path="security" element={<SecuritySettingsPage />} />
      <Route path="assistant-model" element={<AssistantModelPage />} />
      <Route path="agents" element={<AgentsPage />} />
      <Route path="agents/new" element={<NewAgentPage />} />
      <Route path="agents/:id" element={<AgentPage />} />
      <Route path="assistant-look" element={<AssistantAppearancePage />} />
      <Route path="assistant-connectors" element={<ConnectorsPage />} />
      <Route path="assistant-memory" element={<AssistantMemoryPage />} />
      <Route path="data-model/*" element={<DataModelRoutes />} />
      <Route path="*" element={<NotFoundPage />} />
    </Route>
  </Routes>
);
