import { lazyNamed, ListViewsProvider, LoadingBoundary } from 'erxes-ui';
import { useAtomValue } from 'jotai';
import { type PropsWithChildren } from 'react';
import { useMatch } from 'react-router-dom';
import { PageOutlet } from '~/components/CrashBoundary';
import { PageSpinner } from '~/components/PageSpinner';
import { useLiveUpdates } from '~/lib/live';
import { paths } from '~/lib/paths';
import { useMemberAppearance } from '~/modules/appearance/useAppearance';
import { BranchLine } from '~/modules/branch/BranchSlot';
import { AssistantHost } from '~/modules/assistant/AssistantHost';
import { pickingState } from '~/modules/assistant/pickerSession';
import { ChatHost } from '~/modules/chat/ChatHost';
import { usePluginTranslations } from '~/modules/plugins/pluginText';
import { CoreTab } from '~/modules/navigation/CoreTab';
import { LicenseBanner } from '~/modules/license/LicenseBanner';
import { PlanBanner } from '~/modules/plan/PlanBanner';
import { SupportBanner } from '~/modules/plan/SupportBanner';
import { useIsClosed } from '~/modules/plan/usePlan';
import { useSettingsReturn } from '~/modules/settings/components/settingsReturn';
import { PanelRecordOpener } from '~/modules/side-panel/PanelRecordOpener';
import { SidePanelLayout } from '~/modules/side-panel/SidePanelLayout';
import { LIST_VIEWS } from '~/modules/views/listViews';
import { FramedShell } from './FramedShell';

const ClosedWorkspace = lazyNamed(
  () => import('~/modules/plan/ClosedWorkspace'),
  'ClosedWorkspace',
);

/** Plugins' floating widgets, a chunk of their own so the shell stays as small. */
const PluginFloatingWidgets = lazyNamed(
  () => import('~/modules/plugins/PluginFloatingWidgets'),
  'PluginFloatingWidgets',
);

const NotificationAlerts = lazyNamed(
  () => import('~/modules/notifications/NotificationAlerts'),
  'NotificationAlerts',
);

const PickerBar = lazyNamed(() => import('~/modules/assistant/PickerBar'), 'PickerBar');

/** The bar for selecting parts of the page for a chat, loaded the first time it is used. */
const PickerHost = () => {
  const picking = useAtomValue(pickingState);

  return (
    picking && (
      <LoadingBoundary fallback={null}>
        <PickerBar limit={picking.limit} />
      </LoadingBoundary>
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

  if (!closed || onBilling) return <PageOutlet />;

  return (
    <LoadingBoundary fallback={<PageSpinner />}>
      <ClosedWorkspace />
    </LoadingBoundary>
  );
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
  useSettingsReturn();
  // Plugins' words from their manifests, in the member's language.
  usePluginTranslations();

  const appearance = useMemberAppearance();

  return (
    <FramedShell
      appearance={appearance}
      renderBar={({ vertical, atEnd }) => <CoreTab vertical={vertical} atEnd={atEnd} />}
      outside={
        <div className="contents print:hidden">
          <PageProviders>
            <LoadingBoundary fallback={null}>
              <PluginFloatingWidgets />
            </LoadingBoundary>
          </PageProviders>
        </div>
      }
    >
      <div className="contents print:hidden">
        <PlanBanner />
        <LicenseBanner />
        <SupportBanner />
      </div>
      <BranchLine rail={appearance.layout === 'sidebar'} />
      <PageArea />
      <LoadingBoundary fallback={null}>
        <NotificationAlerts />
      </LoadingBoundary>
      <PickerHost />
    </FramedShell>
  );
};
