import { AppBreadcrumb, PageContainer, PageHeader, PageTabs } from 'erxes-ui';
import { createContext, type ReactNode, use, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { PageOutlet } from '~/components/CrashBoundary';
import { openTab, useSettingsPage } from './settingsMenu';

const ActionsSlot = createContext<HTMLElement | null>(null);

/**
 * The layout of the settings under one menu link: the page's name, the open tab's actions, the
 * tabs the member may open, then the tab, each a route of its own.
 */
export const SettingsPage = ({ of }: { of: string }) => {
  const location = useLocation();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const page = useSettingsPage(of);
  const tabs = page?.tabs ?? [];
  const open = openTab(tabs, location);

  return (
    <PageContainer>
      <PageHeader variant="wrap">
        <PageHeader.Start>
          {page && <AppBreadcrumb items={[{ label: page.name, to: page.to, icon: page.icon }]} />}
        </PageHeader.Start>
        <PageHeader.End ref={setSlot} className="ml-auto flex-wrap justify-end" />
      </PageHeader>
      {page && tabs.length > 0 && (
        <PageTabs label={page.name} tabs={tabs.map((tab) => ({ ...tab, active: tab === open }))} />
      )}
      <div className="flex min-h-0 flex-1 flex-col">
        <ActionsSlot value={slot}>
          <PageOutlet />
        </ActionsSlot>
      </div>
    </PageContainer>
  );
};

/** What the open tab offers to do, on the right of the shared header. */
export const SettingsActions = ({ children }: { children: ReactNode }) => {
  const slot = use(ActionsSlot);

  return slot && createPortal(children, slot);
};
