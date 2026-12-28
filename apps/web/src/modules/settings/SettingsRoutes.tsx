import { CONNECTION_CONTENT_TYPE, lazyNamed } from 'erxes-ui';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { i18n } from '~/i18n';
import { NotFoundPage } from '~/modules/app/NotFoundPage';
import { RecordPage } from '~/modules/side-panel/RecordPage';
import { AuditLogPage } from './audit-log/AuditLogPage';
import { EventDeliveryPage } from './event-delivery/EventDeliveryPage';
import { FileUploadSettingsPage } from './file-upload/FileUploadSettingsPage';
import { GeneralSettingsPage } from './general/GeneralSettingsPage';
import { WebhooksSettingsPage } from './webhooks/WebhooksSettingsPage';
import { LicensePage } from './license/LicensePage';
import { RecycleBinPage } from './recycle-bin/RecycleBinPage';
import { SettingsPage } from './components/SettingsPage';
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

const MemberSecurityPage = lazyNamed(
  () => import('~/modules/security/MemberSecurityPage'),
  'MemberSecurityPage',
);

const TeamMembersPage = lazyNamed(
  () => import('./team-members/TeamMembersPage'),
  'TeamMembersPage',
);

const RolesSettingsPage = lazyNamed(() => import('./roles/RolesSettingsPage'), 'RolesSettingsPage');

const RolePage = lazyNamed(() => import('./roles/RolePage'), 'RolePage');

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

const AssistantSkillsPage = lazyNamed(
  () => import('./assistant/AssistantMemoryPage'),
  'AssistantSkillsPage',
);

const ConnectorsPage = lazyNamed(
  () => import('./assistant/connectors/ConnectorsPage'),
  'ConnectorsPage',
);

const AssistantAppearancePage = lazyNamed(
  () => import('./assistant/AssistantAppearancePage'),
  'AssistantAppearancePage',
);

/**
 * AI employees moved from Settings to Home's rail. Notifications sent before hold the old
 * address (`/settings/agents/<id>`, and `new`), so it opens the page where it is now.
 */
const ToAiEmployee = () => {
  const { id = '' } = useParams();
  const { search } = useLocation();

  return <Navigate to={{ pathname: paths.aiTeam.of(id), search }} replace />;
};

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

const GatewaysPage = lazyNamed(() => import('./payments/GatewaysPage'), 'GatewaysPage');

const InvoicesPage = lazyNamed(() => import('./payments/InvoicesPage'), 'InvoicesPage');

const ReceiptsPage = lazyNamed(() => import('./payments/ReceiptsPage'), 'ReceiptsPage');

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

// An extension's build loads with the page, the first time it opens.
const BillingPage = lazyNamed(() => import('./billing/BillingPage'), 'BillingPage');

const EmailSettingsPage = lazyNamed(() => import('./email/EmailSettingsPage'), 'EmailSettingsPage');

// Chat's words load beside its page: its connected apps and settings are in the chat namespace.
const ChatSettingsPage = lazyNamed(async () => {
  const [page] = await Promise.all([
    import('~/modules/chat/settings/ChatSettingsPage'),
    i18n.loadNamespaces('chat'),
  ]);

  return page;
}, 'ChatSettingsPage');

const IntegrationPage = lazyNamed(
  () => import('./integrations/IntegrationPage'),
  'IntegrationPage',
);

/**
 * Everything under `/settings/*` (mount as `<Route path="settings/*" element={<SettingsRoutes />} />`).
 * The routes in a `SettingsPage` are its tabs, as `settingsMenu.ts` lists them; the others draw
 * a header of their own.
 */
export const SettingsRoutes = () => (
  <Routes>
    <Route element={<SettingsLayout />}>
      <Route index element={<Navigate to={paths.settings.general} replace />} />

      <Route element={<SettingsPage of="profile" />}>
        <Route path="profile" element={<ProfileSettingsPage />} />
        <Route path="security" element={<MemberSecurityPage />} />
        <Route path="notifications" element={<NotificationSettingsPage />} />
        <Route path="appearance" element={<AppearanceSettingsPage />} />
      </Route>

      <Route element={<SettingsPage of="general" />}>
        <Route path="general" element={<GeneralSettingsPage />} />
        <Route path="file-upload" element={<FileUploadSettingsPage />} />
        <Route path="license" element={<LicensePage />} />
        <Route path="support-access" element={<SupportAccessPage />} />
      </Route>

      <Route element={<SettingsPage of="team" />}>
        <Route path="team-members" element={<TeamMembersPage />} />
        <Route path="roles" element={<RolesSettingsPage />} />
        <Route path="roles/:key" element={<RolePage />} />
        <Route path="structure" element={<StructurePage />} />
        <Route path="chat" element={<ChatSettingsPage />} />
      </Route>
      <Route path="team-members/:id" element={<RecordPage contentType="core:user" />} />

      <Route element={<SettingsPage of="payments" />}>
        <Route path="payments" element={<GatewaysPage />} />
        <Route path="payments/invoices" element={<InvoicesPage />} />
        <Route path="payments/receipts" element={<ReceiptsPage />} />
        <Route path="exchange-rates" element={<ExchangeRatesPage />} />
        <Route path="loyalty-programs" element={<LoyaltyProgramsPage />} />
      </Route>
      <Route path="payments/gateways/:key" element={<IntegrationPage />} />
      <Route path="loyalty-programs/new" element={<LoyaltyProgramPage />} />
      <Route path="loyalty-programs/:id" element={<LoyaltyProgramPage />} />

      <Route path="billing" element={<BillingPage />} />

      <Route element={<SettingsPage of="integrations" />}>
        <Route path="integrations" element={<IntegrationsSettingsPage />} />
      </Route>
      <Route path="integrations/:key" element={<IntegrationPage />} />
      <Route
        path="integrations/connections/:id"
        element={<RecordPage contentType={CONNECTION_CONTENT_TYPE} />}
      />

      <Route element={<SettingsPage of="email" />}>
        <Route path="email" element={<EmailSettingsPage />} />
      </Route>

      <Route path="portals" element={<PortalsSettingsPage />} />
      <Route path="portals/:id" element={<PortalPage />} />

      <Route element={<SettingsPage of="ai" />}>
        <Route path="assistant-model" element={<AssistantModelPage />} />
        <Route path="assistant-connectors" element={<ConnectorsPage />} />
        <Route path="assistant-memory" element={<AssistantMemoryPage />} />
        <Route path="assistant-skills" element={<AssistantSkillsPage />} />
        <Route path="assistant-look" element={<AssistantAppearancePage />} />
      </Route>
      <Route path="agents" element={<Navigate to={paths.home} replace />} />
      <Route path="agents/:id" element={<ToAiEmployee />} />
      {/* What these two were before, as bookmarks and emails from then have them. */}
      <Route path="plugins" element={<Navigate to={paths.marketplace.root} replace />} />
      <Route path="plan" element={<Navigate to={paths.settings.billing} replace />} />

      <Route element={<SettingsPage of="data-model" />}>
        <Route path="data-model/*" element={<DataModelRoutes />} />
      </Route>

      <Route element={<SettingsPage of="developer" />}>
        <Route path="api-keys" element={<ApiKeysPage />} />
        <Route path="mcp" element={<McpPage />} />
        <Route path="webhooks" element={<WebhooksSettingsPage />} />
        <Route path="event-delivery" element={<EventDeliveryPage />} />
        <Route path="api-reference/:api?/:audience?" element={<ApiReferencePage />} />
      </Route>
      <Route path="api-keys/new" element={<KeyEditorPage />} />
      <Route path="api-keys/:id" element={<KeyEditorPage />} />

      <Route path="audit-log" element={<AuditLogPage />} />
      <Route path="recycle-bin" element={<RecycleBinPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Route>
  </Routes>
);
