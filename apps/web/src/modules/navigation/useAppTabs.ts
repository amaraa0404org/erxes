import { useAtomValue } from 'jotai';
import { useConfirm } from 'erxes-ui';
import { useEffect, useEffectEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { hasUnsavedChanges } from '~/lib/useLeaveWarning';
import { useLocation, useNavigate } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { pickingState } from '~/modules/assistant/pickerSession';
import { withoutBranch } from '~/modules/branch/branchAddress';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { appOfPath, type NavApp, SETTINGS_APP, useCoreAppLabel, useNavApps } from './apps';
import { type PersonalTabs, usePersonalTabs } from './useAppTabsState';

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
    tabs: opens ? [...previous.tabs, { orgId: here, appId: app.id }] : previous.tabs,
  };
};

/** The app at `pathname`: one of `apps`, or Settings, which opens from its own button. */
const useRouteApp = (apps: NavApp[], pathname: string) => {
  const appLabel = useCoreAppLabel();

  return appOfPath([...apps, { ...SETTINGS_APP, label: appLabel(SETTINGS_APP) }], pathname);
};

/**
 * Browser-like app tabs: opening an app adds a tab, a tab remembers where it was, closing the
 * active tab moves to its neighbour. Each workspace has its own tabs, there again on the way
 * back to it.
 */
export const useAppTabs = (apps: NavApp[]) => {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const confirmLeave = useLeaveConfirm();
  const routeApp = useRouteApp(apps, pathname);
  const { value, here, update } = usePersonalTabs(useWorkspaces());
  const ids = value.tabs.filter(({ orgId }) => orgId === here).map(({ appId }) => appId);
  // Pages the member selects parts of show in the picker's tab, and open none of their own.
  const picking = useAtomValue(pickingState) !== null;

  const arrive = useEffectEvent((location: string) => {
    if (!routeApp) return;

    const page = { here, app: routeApp, location };

    // Written only when the page changes something, not on every visit.
    if (visit(value, page) !== value) update((previous) => visit(previous, page));
  });

  const routeAppId = routeApp?.id;

  // On arriving at a page, not on every change of the tabs: closing the open page's tab must not
  // open it again while the next page is still on its way.
  useEffect(() => {
    if (routeAppId && !picking) arrive(pathname + withoutBranch(search));
  }, [routeAppId, picking, pathname, search]);

  const go = (path: string) => {
    void navigate(path);
  };

  const open = (app: NavApp) => go(value.last[here]?.[app.id] ?? paths.app(app.path));

  /** Keeps this workspace's tabs whose ids are `rest`, in that order. */
  const setIds = (rest: string[]) =>
    update((previous) => ({
      ...previous,
      tabs: [
        ...previous.tabs.filter(({ orgId }) => orgId !== here),
        ...rest.map((appId) => ({ orgId: here, appId })),
      ],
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
    tabs: ids.flatMap((id) => apps.filter((app) => app.id === id)),
    open,
    close,
    closeOthers,
    closeToRight,
    move,
  };
};
