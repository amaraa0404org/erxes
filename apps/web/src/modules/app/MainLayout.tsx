import { ListViewsProvider } from 'erxes-ui';
import { useAtomValue } from 'jotai';
import { type PropsWithChildren, Suspense } from 'react';
import { useMatch } from 'react-router-dom';
import { PageOutlet } from '~/components/CrashBoundary';
import { lazyNamed } from '~/lib/lazyNamed';
import { useLiveUpdates } from '~/lib/live';
import { paths } from '~/lib/paths';
import { useMemberAppearance } from '~/modules/appearance/useAppearance';
import { AssistantHost } from '~/modules/assistant/AssistantHost';
import { pickingState } from '~/modules/assistant/pickerSession';
import { ChatHost } from '~/modules/chat/ChatHost';
import { useDesktopNotifications } from '~/modules/notifications/useDesktopNotifications';
import { useImportantToasts } from '~/modules/notifications/useImportantToasts';
import { usePluginTranslations } from '~/modules/plugins/pluginText';
import { CoreTab } from '~/modules/navigation/CoreTab';
import { CoreTabUserMenu } from '~/modules/navigation/CoreTabUserMenu';
import { LicenseBanner } from '~/modules/license/LicenseBanner';
import { ClosedWorkspace } from '~/modules/plan/ClosedWorkspace';
import { PlanBanner } from '~/modules/plan/PlanBanner';
import { SupportBanner } from '~/modules/plan/SupportBanner';
import { useIsClosed } from '~/modules/plan/usePlan';
import { useSettingsReturn } from '~/modules/settings/components/settingsReturn';
import { PanelRecordOpener } from '~/modules/side-panel/PanelRecordOpener';
import { SidePanelLayout } from '~/modules/side-panel/SidePanelLayout';
import { LIST_VIEWS } from '~/modules/views/listViews';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { FramedShell } from './FramedShell';

/** Plugins' floating widgets, a chunk of their own so the shell stays as small. */
const PluginFloatingWidgets = lazyNamed(
  () => import('~/modules/plugins/PluginFloatingWidgets'),
  'PluginFloatingWidgets',
);

const ReturnTrip = lazyNamed(
  () => import('~/modules/navigation/returnTrip').then((trip) => ({ ReturnTrip: trip.ReturnTrip })),
  'ReturnTrip',
);

/** Only servers with many workspaces have it. */
const WorkspaceRail = lazyNamed(
  () => import('~/modules/workspaces/WorkspaceRail'),
  'WorkspaceRail',
);

const PickerBar = lazyNamed(() => import('~/modules/assistant/PickerBar'), 'PickerBar');

/** The bar for selecting parts of the page for a chat, loaded the first time it is used. */
const PickerHost = () => {
  const picking = useAtomValue(pickingState);

  return (
    picking && (
      <Suspense fallback={null}>
        <PickerBar limit={picking.limit} />
      </Suspense>
    )
  );
};

/** What pages, core's and plugins',and plugins' floating widgets draw inside. */
const PageProviders = ({ children }: PropsWithChildren) => (
  <ListViewsProvider views={LIST_VIEWS}>
    <PanelRecordOpener>{children}</PanelRecordOpener>
  </ListViewsProvider>
);

/** The open page; of a closed workspace only Billing, where it may be opened again. */
const Page = () => {
  const closed = useIsClosed();
  const onBilling = useMatch(paths.settings.billing) !== null;

  return closed && !onBilling ? <ClosedWorkspace /> : <PageOutlet />;
};

/** The open page with the panels beside it: what the page picker selects parts of. */
const PageArea = () => (
  <div
    data-pick-area
    className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden print:block print:overflow-visible"
  >
    <div className="relative flex min-h-0 min-w-0 flex-1 print:block">
      <main
        id="main-content"
        tabIndex={-1}
        className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background outline-none print:block print:overflow-visible"
      >
        <PageProviders>
          <Page />
        </PageProviders>
      </main>
      <div className="contents print:hidden">
        <AssistantHost />
        <ChatHost />
      </div>
    </div>
    <div className="contents print:hidden">
      <SidePanelLayout />
    </div>
  </div>
);

/**
 * The signed-in frame: the top bar, then the open
 * app, which draws its own sidebar (AppLayout) or, for plugins, everything. Plugins' floating
 * widgets sit beside it, so a navigation keeps them mounted.
 */
export const MainLayout = () => {
  // Inbox and timelines update as changes happen (one stream per browser).
  useLiveUpdates();
  // New inbox items as desktop notifications, when the member turned them on.
  useDesktopNotifications();
  // Important ones arriving now as a toast too.
  useImportantToasts();
  useSettingsReturn();
  // Plugins' words from their manifests, in the member's language.
  usePluginTranslations();

  return (
    <FramedShell
      appearance={useMemberAppearance()}
      rail={
        useWorkspaces()?.personal && (
          <Suspense fallback={<div className="w-14 shrink-0" />}>
            <WorkspaceRail account={<CoreTabUserMenu />} />
          </Suspense>
        )
      }
      renderBar={({ vertical, atEnd }) => <CoreTab vertical={vertical} atEnd={atEnd} />}
      outside={
        <div className="contents print:hidden">
          <PageProviders>
            <Suspense fallback={null}>
              <PluginFloatingWidgets />
            </Suspense>
          </PageProviders>
        </div>
      }
    >
      <div className="contents print:hidden">
        <PlanBanner />
        <LicenseBanner />
        <SupportBanner />
      </div>
      <PageArea />
      <Suspense fallback={null}>
        <ReturnTrip />
      </Suspense>
      <PickerHost />
    </FramedShell>
  );
};
