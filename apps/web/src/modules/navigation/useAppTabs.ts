import { IconApps } from '@tabler/icons-react';
import { useConfirm } from 'erxes-ui';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { hasUnsavedChanges } from '~/lib/useLeaveWarning';
import { useLocation, useNavigate } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { openWorkspace, useWorkspaces, type WorkspaceState } from '~/modules/workspaces/workspaces';
import { appOfPath, type NavApp, SETTINGS_APP, useCoreAppLabel } from './apps';
import { type PersonalTabs, tabIdOf, type TabEntry, usePersonalTabs } from './useAppTabsState';

/** A tab in the bar: an app here, or (with `workspace`) one open in another organisation. */
export interface AppTab extends NavApp {
  /** The organisation the tab was opened in, when it is not this page's. It opens there. */
  workspace?: { orgId: string; name: string; appId: string };
}

/** Closing the open page's tab (`leaving`) with unsaved changes on it asks first. */
const useLeaveConfirm = () => {
  const { t } = useTranslation('common', { keyPrefix: 'navigation' });
  const { confirm } = useConfirm();

  return (leaving: boolean, then: () => void) => {
    if (!leaving || !hasUnsavedChanges()) return then();

    void confirm({
      message: t('close-unsaved', 'Close with unsaved changes?'),
      options: {
        description: t('close-unsaved-description', 'This page has changes that aren’t saved yet.'),
        okLabel: t('close-unsaved-ok', 'Close'),
      },
    }).then(then);
  };
};

/**
 * The bar's tabs: this organisation's apps that are loaded (a plugin's tab waits while it
 * loads, and stays if it is gone), then the tabs of other organisations the session still
 * works in, named by their organisation.
 */
const tabsOf = (entries: TabEntry[], here: string, apps: NavApp[], state: WorkspaceState | null) =>
  entries.flatMap((entry): AppTab[] => {
    const app = apps.find(({ id }) => id === entry.appId);

    if (entry.orgId === here) return app ? [app] : [];

    const org = state?.organizations.find(({ orgId }) => orgId === entry.orgId);

    if (!state?.enabled || !org) return [];

    return [
      {
        id: tabIdOf(entry, here),
        label: entry.label,
        icon: app?.icon ?? IconApps,
        path: entry.appPath,
        kind: app?.kind ?? 'plugin',
        workspace: { orgId: org.orgId, name: org.name, appId: entry.appId },
      },
    ];
  });

/**
 * Where the page at `location` puts the tabs: its app's last page, and its tab open. Settings
 * opens a tab only where it is the organisation's (`settingsTab`, with linked organisations);
 * alone it has the gear.
 */
const visit = (
  previous: PersonalTabs,
  {
    here,
    app,
    location,
    settingsTab,
  }: { here: string; app: NavApp; location: string; settingsTab: boolean },
) => {
  const lastHere = previous.last[here] ?? {};
  // A print page (`/<app>/print/...`) opens in its own browser tab, so the app tab never
  // returns to it.
  const remember = !location.startsWith(`/${app.path}/print/`) && lastHere[app.id] !== location;

  const opens =
    (settingsTab || app.id !== SETTINGS_APP.id) &&
    !previous.tabs.some((tab) => tab.orgId === here && tab.appId === app.id);

  if (!remember && !opens) return previous;

  return {
    ...previous,
    last: remember
      ? { ...previous.last, [here]: { ...lastHere, [app.id]: location } }
      : previous.last,
    tabs: opens
      ? [
          ...previous.tabs,
          { orgId: here, appId: app.id, label: app.label.slice(0, 120), appPath: app.path },
        ]
      : previous.tabs,
  };
};

/**
 * The apps that open tabs and the app at `pathname`. With linked organisations Settings is the
 * organisation's, a tab like its apps.
 */
const useTabApps = (apps: NavApp[], pathname: string) => {
  const appLabel = useCoreAppLabel();
  const state = useWorkspaces();
  const settingsTab = state?.enabled === true;
  const settings = { ...SETTINGS_APP, label: appLabel(SETTINGS_APP) };

  return {
    state,
    settingsTab,
    tabApps: settingsTab ? [...apps, settings] : apps,
    routeApp: appOfPath([...apps, settings], pathname),
  };
};

/**
 * Browser-like app tabs: opening an app adds a tab, a tab remembers where it was, closing the
 * active tab moves to its neighbour. Tabs are the person's: they stay open when the workspace
 * changes, each in the organisation it was opened in, and each organisation's apps return to
 * where they were in that organisation.
 */
export const useAppTabs = (apps: NavApp[]) => {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const confirmLeave = useLeaveConfirm();
  const { state, settingsTab, tabApps, routeApp } = useTabApps(apps, pathname);
  const { value, here, update } = usePersonalTabs(state);
  const ids = value.tabs.map((entry) => tabIdOf(entry, here));

  useEffect(() => {
    if (!routeApp) return;

    const page = { here, app: routeApp, location: pathname + search, settingsTab };

    // Written only when the page changes something, not on every render.
    if (visit(value, page) !== value) update((previous) => visit(previous, page));
  }, [routeApp, pathname, search, here, value, update, settingsTab]);

  const go = (path: string) => {
    void navigate(path);
  };

  const open = (app: AppTab) => {
    const { workspace } = app;

    if (workspace) {
      openWorkspace(
        workspace.orgId,
        value.last[workspace.orgId]?.[workspace.appId] ?? paths.app(app.path),
      );
    } else go(value.last[here]?.[app.id] ?? paths.app(app.path));
  };

  /** Keeps the tabs whose ids are `rest`, in that order. */
  const setIds = (rest: string[]) =>
    update((previous) => ({
      ...previous,
      tabs: rest.flatMap((id) => previous.tabs.filter((entry) => tabIdOf(entry, here) === id)),
    }));

  const leave = (rest: string[], then: () => void) =>
    confirmLeave(Boolean(routeApp) && !rest.includes(routeApp?.id ?? ''), then);

  /** Opens this organisation's app `id`, or the home page when it isn't one. */
  const openHere = (id: string | undefined) => {
    const next = tabApps.find((app) => app.id === id);

    if (next) open(next);
    else go(paths.home);
  };

  const close = (id: string) => {
    const index = ids.indexOf(id);
    const rest = ids.filter((openId) => openId !== id);

    leave(rest, () => {
      setIds(rest);

      if (routeApp?.id === id) openHere(rest[index] ?? rest[index - 1]);
    });
  };

  /** Closes tabs and, if the active one went, moves to the first that is left. */
  const keepOnly = (keep: (id: string, index: number) => boolean) => {
    const rest = ids.filter(keep);

    leave(rest, () => {
      setIds(rest);

      const tabbed = settingsTab || routeApp?.id !== SETTINGS_APP.id;

      if (routeApp && !rest.includes(routeApp.id) && tabbed) {
        openHere(rest[0]);
      }
    });
  };

  const closeOthers = (id: string) => keepOnly((openId) => openId === id);

  const closeToRight = (id: string) => {
    const index = ids.indexOf(id);

    keepOnly((_openId, i) => i <= index);
  };

  /** Drag and drop: puts `fromId` where `toId` is. */
  const move = (fromId: string, toId: string) => {
    const from = ids.indexOf(fromId);
    const to = ids.indexOf(toId);

    if (from < 0 || to < 0) return;

    const next = [...ids];
    next.splice(to, 0, ...next.splice(from, 1));
    setIds(next);
  };

  return {
    routeApp,
    // Tabs of plugins that are still loading (or gone) are kept but not drawn.
    tabs: tabsOf(value.tabs, here, tabApps, state),
    open,
    close,
    closeOthers,
    closeToRight,
    move,
  };
};
