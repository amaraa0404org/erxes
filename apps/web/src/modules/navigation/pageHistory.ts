import { orgBasePath, orgOfPath } from '@erxes/core-contract/workspacePaths';
import { useSyncExternalStore } from 'react';
import type { NavigateFunction } from 'react-router-dom';
import { z } from 'zod';
import { paths } from '~/lib/paths';
import { isPersonalPage, type WorkspaceState } from '~/modules/workspaces/workspaces';

/*
 * The pages this tab showed before the open one. The browser's own list (`window.navigation`,
 * in every current browser since January 2026) has them across full page loads, so from Profile
 * back into a workspace too, and ends where another site begins. An older browser only says
 * whether the router has a step to take back (`history.state.idx`).
 */

/** An earlier page: its place in the browser's list, or in an older browser just one step back. */
export interface EarlierPage {
  key: string | null;
  /** As the router names it; null where the browser doesn't tell, as is `href`. */
  pathname: string | null;
  /** Its whole address on this site. */
  href: string | null;
  /** Going there loads a page, so the browser itself asks about unsaved changes. */
  loads: boolean;
}

const browserPages = () => ('navigation' in window ? window.navigation : null);

/** Pages on the way to another: signing in, joining, and core's own addresses. */
const PASSED_THROUGH = [
  paths.signIn,
  paths.welcome,
  paths.connect,
  paths.resetPassword,
  paths.acceptInvitation,
  paths.confirmReplyTo,
  '/core',
];

const isUnder = (pathname: string, root: string) =>
  pathname === root || pathname.startsWith(`${root}/`);

/**
 * Whether the person can still open a page of workspace `orgId`, or outside them all. Someone
 * with workspaces of their own has only Profile outside them: any other address sends them on.
 */
const opens = (state: WorkspaceState | null, orgId: string | null, pathname: string) => {
  if (!state) return true;

  if (!state.scoped) return orgId === null;

  return orgId === null
    ? state.personal && isPersonalPage(pathname)
    : state.organizations.some((workspace) => workspace.orgId === orgId);
};

/** An erxes page someone can go back to; null for anything else. */
const pageOf = (address: string | null, state: WorkspaceState | null) => {
  const url = address === null ? null : URL.parse(address);

  if (url?.origin !== window.location.origin) return null;

  const orgId = orgOfPath(url.pathname);
  const base = orgId === null ? '' : orgBasePath(orgId);
  const pathname = url.pathname.slice(base.length) || paths.home;

  if (PASSED_THROUGH.some((root) => isUnder(pathname, root))) return null;

  return opens(state, orgId, pathname)
    ? { pathname, href: `${url.pathname}${url.search}${url.hash}` }
    : null;
};

const RouterStep = z.object({ idx: z.number() });

/** The page to go back to: the last one that isn't this one again, or a stop on the way here. */
export const pageBefore = (state: WorkspaceState | null): EarlierPage | null => {
  const pages = browserPages();

  if (!pages) {
    const step = RouterStep.safeParse(window.history.state).data;

    return step && step.idx > 0 ? { key: null, pathname: null, href: null, loads: false } : null;
  }

  const current = pages.currentEntry;

  if (!current) return null;

  for (const entry of pages.entries().slice(0, current.index).toReversed()) {
    const page = entry.url === current.url ? null : pageOf(entry.url, state);

    if (page) return { key: entry.key, ...page, loads: !entry.sameDocument };
  }

  return null;
};

const subscribe = (changed: () => void) => {
  const pages = browserPages();

  pages?.addEventListener('currententrychange', changed);
  window.addEventListener('popstate', changed);

  return () => {
    pages?.removeEventListener('currententrychange', changed);
    window.removeEventListener('popstate', changed);
  };
};

/** The address of the page to go back to, kept current; '' where the browser doesn't tell it. */
export const useAddressBefore = (state: WorkspaceState | null) =>
  useSyncExternalStore(subscribe, () => {
    const page = pageBefore(state);

    return page && (page.href ?? '');
  });

/** The open page's place in the browser's list; null in an older browser. */
export const currentPageKey = () => browserPages()?.currentEntry?.key ?? null;

/** Back to the page at `key`, as it was left; false when this tab no longer has it. */
export const returnToPage = (key: string | null) => {
  const pages = browserPages();

  if (!pages || key === null || !pages.entries().some((entry) => entry.key === key)) return false;

  const { committed, finished } = pages.traverseTo(key);

  // Both fail when a faster click, or the person staying on unsaved work, stops it: nothing to do.
  void Promise.allSettled([committed, finished]);

  return true;
};

/** An older browser takes a step back a moment after it is asked: until then a click asks no more. */
const STEP_MS = 1000;
let stepping = false;

const stepBack = (navigate: NavigateFunction) => {
  if (stepping) return;

  stepping = true;

  const stepped = () => {
    stepping = false;
    window.clearTimeout(timer);
    window.removeEventListener('popstate', stepped);
  };

  // The step can be a closed frame's own, which this page isn't told of.
  const timer = window.setTimeout(stepped, STEP_MS);

  window.addEventListener('popstate', stepped);
  void navigate(-1);
};

export const goToPage = ({ key }: EarlierPage, navigate: NavigateFunction) => {
  if (key === null) stepBack(navigate);
  else returnToPage(key);
};
