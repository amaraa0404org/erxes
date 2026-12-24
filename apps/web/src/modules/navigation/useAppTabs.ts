import { useAtomValue } from 'jotai';
import { IconApps } from '@tabler/icons-react';
import { useConfirm } from 'erxes-ui';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { hasUnsavedChanges } from '~/lib/useLeaveWarning';
import { useLocation, useNavigate } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { pickingState } from '~/modules/assistant/pickerSession';
import { openWorkspace, useWorkspaces, type WorkspaceState } from '~/modules/workspaces/workspaces';
import { appOfPath, type NavApp, SETTINGS_APP, useCoreAppLabel, useNavApps } from './apps';
import { type PersonalTabs, tabIdOf, type TabEntry, usePersonalTabs } from './useAppTabsState';

/** A tab in the bar: an app here, or (with `workspace`) one open in another organisation. */
export interface AppTab extends NavApp {
  /** The organisation the tab was opened in, when it is not this page's. It opens there. */
  workspace?: { orgId: string; name: string; appId: string };
}

/** Finds the page of the app the member used last here, else their first app. */
export const useLastAppPath = () => {
  const { value, here } = usePersonalTabs(useWorkspaces());
  const apps = useNavApps();
  const last = value.last[here] ?? {};

  return () => {
    const recent = Object.keys(last).findLast((id) => apps.some((app) => app.id === id));
    const app = apps.find(({ id }) => id === recent) ?? apps[0] ?? SETTINGS_APP;

    return last[app.id] ?? paths.app(app.path);
  };
};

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
 * has its own button, so it opens no tab, but its button returns to where it was.
 */
const visit = (
  previous: PersonalTabs,
  { here, app, location }: { here: string; app: NavApp; location: string },
) => {
  const lastHere = previous.last[here] ?? {};
  // A print page (`/<app>/print/...`) opens in its own browser tab, so the app tab never
  // returns to it.
  const { [app.id]: before, ...others } = lastHere;

  const remember =
    !location.startsWith(`/${app.path}/print/`) &&
    (before !== location || Object.keys(lastHere).at(-1) !== app.id);

  const opens =
    app.id !== SETTINGS_APP.id &&
    !previous.tabs.some((tab) => tab.orgId === here && tab.appId === app.id);

  if (!remember && !opens) return previous;

  return {
    ...previous,
    last: remember
      ? { ...previous.last, [here]: { ...others, [app.id]: location } }
      : previous.last,
    tabs: opens
      ? [
          ...previous.tabs,
          { orgId: here, appId: app.id, label: app.label.slice(0, 120), appPath: app.path },
        ]
      : previous.tabs,
  };
};

/** The app at `pathname`: one of `apps`, or Settings, which opens from its own button. */
const useRouteApp = (apps: NavApp[], pathname: string) => {
  const appLabel = useCoreAppLabel();

  return appOfPath([...apps, { ...SETTINGS_APP, label: appLabel(SETTINGS_APP) }], pathname);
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
  const state = useWorkspaces();
  const routeApp = useRouteApp(apps, pathname);
  const { value, here, update } = usePersonalTabs(state);
  const ids = value.tabs.map((entry) => tabIdOf(entry, here));
  // Pages the member selects parts of show in the picker's tab, and open none of their own.
  const picking = useAtomValue(pickingState) !== null;

  useEffect(() => {
    if (!routeApp || picking) return;

    const page = { here, app: routeApp, location: pathname + search };

    // Written only when the page changes something, not on every render.
    if (visit(value, page) !== value) update((previous) => visit(previous, page));
  }, [routeApp, picking, pathname, search, here, value, update]);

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
    const next = apps.find((app) => app.id === id);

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

      // Settings has no tab, so closing tabs leaves it open.
      if (routeApp && routeApp.id !== SETTINGS_APP.id && !rest.includes(routeApp.id)) {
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
    tabs: tabsOf(value.tabs, here, apps, state),
    open,
    close,
    closeOthers,
    closeToRight,
    move,
  };
};
