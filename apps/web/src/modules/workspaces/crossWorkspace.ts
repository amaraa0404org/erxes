import {
  type CoreQueryUtils,
  isApiError,
  orpc,
  WORKSPACE_KEY,
  workspaceOrpc,
} from '@erxes/core-contract/client';
import { type Query, type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import {
  openWorkspace,
  type Workspace,
  type WorkspaceState,
  workspaceAddress,
  workspacesQuery,
} from './workspaces';

/** An organisation the top bar reaches, as `workspaces.list` verified it for this session. */
export interface WorkspaceTarget {
  orgId: string;
  name: string;
  /** The member this person is there. */
  userId: string;
  /** This tab's organisation. */
  current: boolean;
  /** Core calls there: `orpc` for this tab's organisation, `workspaceOrpc` for another. */
  api: CoreQueryUtils;
}

/** Every organisation, or one picked by id: what search and notifications show. */
export const ALL_WORKSPACES = '*';

export type WorkspaceScope = typeof ALL_WORKSPACES | (string & {});

/**
 * Every organisation of `organizations` as one this page isn't in, for a page outside all of
 * them (`/profile`): each is read through its own client and opens in its own address.
 */
const personalWorkspaceTargets = (
  organizations: Pick<Workspace, 'orgId' | 'name' | 'userId'>[],
): WorkspaceTarget[] =>
  organizations.map(({ orgId, name, userId }) => ({
    orgId,
    name,
    userId,
    current: false,
    api: workspaceOrpc(orgId, userId),
  }));

/**
 * The session's organisations, this tab's first, when the top bar reaches across them: linked
 * organisations on, and either this tab in one of several, or a page outside every one
 * (`/profile`, all of them, none current). Null otherwise, so a single organisation, the switch
 * off or a session core couldn't list works as before.
 */
export const workspaceTargetsOf = (state: WorkspaceState | null): WorkspaceTarget[] | null => {
  if (!state?.personal) return null;

  const { current } = state;

  if (!current) return personalWorkspaceTargets(state.organizations);

  if (state.organizations.length < 2) return null;

  const others = state.organizations.filter(({ orgId }) => orgId !== current.orgId);

  return [current, ...others].map(({ orgId, name, userId }) => {
    const isCurrent = orgId === current.orgId;

    return {
      orgId,
      name,
      userId,
      current: isCurrent,
      api: isCurrent ? orpc : workspaceOrpc(orgId, userId),
    };
  });
};

/** The first part of a query that reads several organisations at once (`crossWorkspaceKey`). */
export const CROSS_KEY = 'cross-workspace';

/**
 * The key of a query `name` that reads every one of `targets`: each organisation and member is
 * in it, so the cache is dropped with any of them.
 */
export const crossWorkspaceKey = (name: string, targets: WorkspaceTarget[]) => [
  CROSS_KEY,
  name,
  ...targets.map(({ orgId, userId }) => [orgId, userId]),
];

const isText = (value: unknown): value is string => typeof value === 'string';

/** The organisations and members a cached query read, as `workspaceOrpc` and `crossWorkspaceKey` key them. */
const pair = (orgId: unknown, userId: unknown) =>
  isText(orgId) && isText(userId) ? [{ orgId, userId }] : [];

const workspacesOfKey = (key: Query['queryKey']) => {
  const [path] = key;

  if (!Array.isArray(path)) return [];

  const parts: unknown[] = path;

  if (parts[0] === WORKSPACE_KEY) return pair(parts[1], parts[2]);

  if (parts[0] !== CROSS_KEY) return [];

  return parts.slice(2).flatMap((each) => (Array.isArray(each) ? pair(each[0], each[1]) : []));
};

/**
 * Drops every cached answer from an organisation or member this session no longer works as:
 * unlinked, disabled, or another person signed in. Nothing of theirs stays to show.
 */
export const forgetUnlistedWorkspaces = (client: QueryClient, state: WorkspaceState | null) => {
  if (!state) return;

  const allowed = new Set(
    state.organizations.map(({ orgId, userId }) => JSON.stringify([orgId, userId])),
  );

  client.removeQueries({
    predicate: ({ queryKey }) =>
      workspacesOfKey(queryKey).some(
        ({ orgId, userId }) => !allowed.has(JSON.stringify([orgId, userId])),
      ),
  });
};

/**
 * Forgets an organisation that refused this session: its cached answers go at once and the
 * organisation list is read again, so it leaves every list.
 */
const dropWorkspace = (client: QueryClient, orgId: string) => {
  client.removeQueries({
    predicate: ({ queryKey }) => workspacesOfKey(queryKey).some((each) => each.orgId === orgId),
  });
  void client.invalidateQueries({ queryKey: workspacesQuery.queryKey });
};

/** Whether `error` says this session can't work in that organisation any more. */
const isRefused = (error: unknown) => isApiError(error, 'WORKSPACE_UNAVAILABLE');

/** Forgets `orgId` when `error` is its refusal; true when it was. */
export const forgetRefusedWorkspace = (client: QueryClient, orgId: string, error: unknown) => {
  if (!isRefused(error)) return false;

  dropWorkspace(client, orgId);

  return true;
};

/**
 * Forgets an organisation when one of its answers says this session can't work there any more.
 * `failures` pairs each organisation with its query's error.
 */
export const useForgetRefused = (failures: { orgId: string; error: unknown }[]) => {
  const client = useQueryClient();

  // A string, so the effect runs when the set of refusals changes, not on every render.
  const refused = failures
    .filter(({ error }) => isRefused(error))
    .map(({ orgId }) => orgId)
    .join('\n');

  useEffect(() => {
    for (const orgId of refused ? refused.split('\n') : []) dropWorkspace(client, orgId);
  }, [client, refused]);
};

/** The targets of `scope`: every organisation, or the one picked while it is still listed. */
export const targetsInScope = (targets: WorkspaceTarget[], scope: WorkspaceScope) => {
  if (scope === ALL_WORKSPACES) return targets;

  const picked = targets.filter(({ orgId }) => orgId === scope);

  return picked.length ? picked : targets;
};

/**
 * The address of app page `path` in `target`'s organisation: the router path in this tab's,
 * `/o/<orgId>/…` in another. Only same-site app paths pass; anything else opens its home.
 */
export const targetHref = (target: Pick<WorkspaceTarget, 'orgId' | 'current'>, path: string) =>
  target.current ? path : workspaceAddress(target.orgId, path);

/** Opens app page `path` in `target`'s organisation: navigates here, loads the page there. */
export const openInTarget = (
  target: Pick<WorkspaceTarget, 'orgId' | 'current'>,
  path: string,
  navigate: (path: string) => void,
) => (target.current ? navigate(path) : openWorkspace(target.orgId, path));
