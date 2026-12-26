import { workspaceOrgId } from '@erxes/core-contract/client';
import { orgOfPath } from '@erxes/core-contract/workspacePaths';
import { type ReactNode, useContext, useMemo } from 'react';
import {
  BrowserRouter,
  createPath,
  type Navigator,
  parsePath,
  type Path,
  type To,
  UNSAFE_NavigationContext as NavigationContext,
} from 'react-router-dom';
import { isPersonalPage, routerBasename } from './workspaces';

/**
 * Where `to` leads, after the router put this workspace's `/o/<orgId>` in front of it. Behind it
 * can be a whole address, as a plugin that asks about unsaved work reads it off a link: then that
 * is the address, and one outside this workspace `loads` as a page.
 */
const leadsTo = (to: To): { path: Partial<Path>; loads: boolean } => {
  const path = typeof to === 'string' ? parsePath(to) : to;
  const base = routerBasename ?? '';

  if (!path.pathname?.startsWith(`${base}/`)) return { path, loads: false };

  const pathname = path.pathname.slice(base.length);
  const orgId = orgOfPath(pathname);

  if (orgId === null && !(base && isPersonalPage(pathname))) return { path, loads: false };

  return { path: { ...path, pathname }, loads: orgId !== workspaceOrgId };
};

/** `history` for addresses that may name their workspace themselves. */
const forWholeAddresses = (history: Navigator): Navigator => ({
  ...history,
  createHref: (to) => history.createHref(leadsTo(to).path),
  push: (to, state: unknown, options) => {
    const { path, loads } = leadsTo(to);

    if (loads) window.location.assign(createPath(path));
    else history.push(path, state, options);
  },
  replace: (to, state: unknown, options) => {
    const { path, loads } = leadsTo(to);

    if (loads) window.location.replace(createPath(path));
    else history.replace(path, state, options);
  },
});

const WholeAddresses = ({ children }: { children: ReactNode }) => {
  const router = useContext(NavigationContext);

  const value = useMemo(
    () => ({ ...router, navigator: forWholeAddresses(router.navigator) }),
    [router],
  );

  return <NavigationContext value={value}>{children}</NavigationContext>;
};

/** The router of this tab: under `/o/<orgId>/` every route and link is that workspace's. */
export const WorkspaceRouter = ({ children }: { children: ReactNode }) => (
  <BrowserRouter basename={routerBasename}>
    <WholeAddresses>{children}</WholeAddresses>
  </BrowserRouter>
);
