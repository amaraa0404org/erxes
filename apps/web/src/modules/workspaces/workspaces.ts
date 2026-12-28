import { orgBasePath, orpc, scopeCoreAddress, workspaceOrgId } from '@erxes/core-contract/client';
import { ORG_QUERY, orgOfPath, ownPage } from '@erxes/core-contract/workspacePaths';
import { useQuery } from '@tanstack/react-query';
import { stored } from 'erxes-ui';
import { useAtomValue } from 'jotai';
import { createContext, useContext } from 'react';
import { z } from 'zod';
import { nextPage } from '~/lib/nextPage';
import { paths } from '~/lib/paths';

/** The session's organisations: `personal`, `homeOrgId` and `organizations`. */
export type Workspaces = Awaited<ReturnType<typeof orpc.workspaces.list.call>>;

export type Workspace = Workspaces['organizations'][number];

/** The session's organisations, read from its home session in any tab, and again when they change. */
export const workspacesQuery = orpc.workspaces.list.queryOptions({
  staleTime: 60_000,
  retry: false,
  meta: { person: ['workspaces'] },
});

export const useWorkspacesQuery = () => useQuery(workspacesQuery);

/** What the signed-in app knows about organisations: the list, and the one this tab is in. */
export interface WorkspaceState extends Workspaces {
  /** This tab's organisation; the home one on an unscoped page. */
  current: Workspace | null;
}

export const WorkspacesContext = createContext<WorkspaceState | null>(null);

/** The session's organisations, or null when core didn't answer (the app then works as one). */
export const useWorkspaces = () => useContext(WorkspacesContext);

/** The organisation picked last, offered first after the next sign-in too. Never access. */
export const lastWorkspaceState = stored<string | null>({
  key: 'erxes:ui:last-workspace',
  schema: z.string().nullable(),
  initial: null,
});

/** The one of a person's `organizations` used last, else their first; undefined with none. */
export const useLastWorkspace = <T extends { orgId: string }>(organizations: T[]) => {
  const last = useAtomValue(lastWorkspaceState);

  return organizations.find(({ orgId }) => orgId === last) ?? organizations[0];
};

/** The organisation an address of this site is of: its `/o/<orgId>/`, or `erxesOrg` on core's. */
export const organizationOf = (address: string) => {
  const { pathname, searchParams } = new URL(address, window.location.origin);

  return (
    orgOfPath(pathname) ?? (pathname.startsWith('/core/') ? searchParams.get(ORG_QUERY) : null)
  );
};

/**
 * What a signed-out page sends to name its organisation (sign-in, its providers, a password reset):
 * its own, or the one whose page sent the person to sign in. Else nothing, and core finds it.
 */
export const pageOrganization = () => {
  const organizationId = workspaceOrgId ?? organizationOf(nextPage() ?? paths.home);

  return organizationId ? { organizationId } : {};
};

/** The router's base on a page under `/o/<orgId>/`; none on an unscoped page. */
export const routerBasename = workspaceOrgId ? orgBasePath(workspaceOrgId) : undefined;

/** Whether `page` is one of a person's own, outside every workspace. */
export const isPersonalPage = (page: string) =>
  [paths.personal.root, paths.server].some((root) => page === root || page.startsWith(`${root}/`));

/** The page's path as the router sees it, outside React: without the `/o/<orgId>` base. */
export const routerPathname = () =>
  window.location.pathname.slice(routerBasename?.length ?? 0) || paths.home;

/**
 * An address for a plain `<a>` the router doesn't follow: an app path gets this tab's
 * `/o/<orgId>` base and a core address its `erxesOrg`, so the link stays in this organisation.
 * Other addresses pass as they are.
 */
export const linkHref = (href: string) => {
  if (href.startsWith('/core/')) return scopeCoreAddress(href);

  if (!routerBasename || !href.startsWith('/') || href.startsWith('//')) return href;

  return `${routerBasename}${href}`;
};

/** A full address of app page `path` in this tab's organisation, to copy and share. */
export const shareableAddress = (path: string) =>
  `${window.location.origin}${routerBasename ?? ''}${path}`;

/**
 * The page `path` (an app address from `paths`, with its query) in organisation `orgId`.
 * Only same-site app paths pass; anything else opens the organisation's home.
 */
export const workspaceAddress = (orgId: string, path: string = paths.home) => {
  const page = ownPage(path);

  return `${orgBasePath(orgId)}${page && !page.startsWith('/o/') ? page : paths.home}`;
};

/** `address`, or first a workspace's own sign-in when it only opens with one (`signIn`). */
export const signedInFirst = (signIn: Workspace['signIn'], address: string) =>
  signIn ? `${signIn.url}?next=${encodeURIComponent(address)}` : address;

/** The way into a workspace at page `path`. */
export const workspaceHref = ({ orgId, signIn }: Workspace, path?: string) =>
  signedInFirst(signIn, workspaceAddress(orgId, path));

/**
 * Where a switch from `path` lands in another organisation: Billing stays on Billing,
 * everything else opens the organisation's home, since a record id from one organisation
 * means nothing in another.
 */
export const switchTarget = (path: string) =>
  path.startsWith(paths.settings.billing) ? paths.settings.billing : paths.home;

/**
 * Opens organisation `orgId` in this tab. A new page drops every cache, stream, plugin and
 * assistant state of the old organisation; a page with unsaved edits asks first.
 */
export const openWorkspace = (orgId: string, path?: string) =>
  window.location.assign(workspaceAddress(orgId, path));

/** Two letters for an organisation's badge. */
export const workspaceInitials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join('')
    .toUpperCase() || '?';

/**
 * The tints an organisation's badge takes: each semantic colour at 15% under its own text
 * shade, which reads at AA in both themes.
 */
export const WORKSPACE_TONES = [
  'bg-primary/15 text-primary-text',
  'bg-info/15 text-info-text',
  'bg-success/15 text-success-text',
  'bg-warning/15 text-warning-text',
  'bg-destructive/15 text-destructive-text',
] as const;

/**
 * An organisation's tint, picked by its name: the same name gets the same colour in every tab,
 * so the switcher, tabs, search and the bell tell organisations apart at a glance.
 */
export const workspaceTone = (name: string) => {
  let hash = 0;

  for (const char of name.trim().toLocaleLowerCase()) {
    hash = Math.imul(hash, 31) + (char.codePointAt(0) ?? 0);
  }

  return WORKSPACE_TONES[(hash >>> 0) % WORKSPACE_TONES.length] ?? WORKSPACE_TONES[0];
};
