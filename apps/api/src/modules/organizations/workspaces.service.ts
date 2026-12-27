import {
  entitlements,
  newId,
  organizations,
  runAs,
  system,
  type Transaction,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import type { Workspaces, WorkspaceStatus } from '@erxes/extension';
import { eq } from 'drizzle-orm';
import { fail, fromDatabase } from '~/http/errors';
import { inOrder } from '~/lib/sequence';
import { recordAudit } from '~/modules/audit/audit.service';
import { liftHalt } from '~/modules/email/limits.service';
import { forgetEntitlements, refreshEntitlements } from '~/modules/plans/entitlements';
import { tellOwnersOfClosing, tellOwnersOfStanding } from './closingNotices';
import { restoreWorkspace, startWorkspaceDeletion } from './deletion';
import { insertOrganization } from './organizations.service';
import { currentServerRules, forgetServerRules, setServerRules } from './serverRules';
import { assertState, standingOf } from './standing';
import { clearStorageOverride, listStorageOverrides, setStorageOverride } from './storageOverrides';
import { giveTimeBack } from './timeBack';
import { workspaceDetails } from './workspaceDetails';
import { tellPluginManagers } from './workspaceNotices';
import { getWorkspace, listWorkspaces, workspaceTotals } from './workspaceRows';

const noSuchWorkspace = () => fail('NOT_FOUND', 'No such workspace');

/** An address another workspace has is TAKEN, as members' own requests answer it. */
const taken = (error: unknown) => {
  throw fromDatabase(error);
};

const create: Workspaces['create'] = async ({ name, subdomain, country, owner }) => {
  const { organization } = await withSystem('new workspace', async (tx) => {
    const made = await insertOrganization(tx, {
      name,
      country,
      subdomain: subdomain ?? `org-${newId().toLowerCase()}`,
      owner,
    });

    await withOrg(made.organization.id, (scoped) =>
      runAs(system('server console'), () =>
        recordAudit(scoped, {
          action: 'organization.created',
          targetType: 'organization',
          targetId: made.organization.id,
          targetLabel: name,
        }),
      ),
    );

    return made;
  }).catch(taken);

  return { orgId: organization.id };
};

const requireReason = (reason: string) => {
  if (reason.trim()) return;

  const message = 'Say why it is closed: its owners read it';

  throw fail('INVALID_INPUT', message, { issues: [{ path: ['reason'], message }] });
};

/** The workspace, held until its change is saved: two changes at once come one after the other. */
const held = async (tx: Transaction, orgId: string) => {
  const [org] = await tx
    .select({
      name: organizations.name,
      deletedAt: organizations.deletedAt,
      deletedBy: organizations.deletedBy,
    })
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .for('no key update')
    .limit(1);

  return org;
};

interface StandingChange {
  orgId: string;
  name: string;
  status: WorkspaceStatus;
  /** Null once it is open. */
  reason: string | null;
  was: Awaited<ReturnType<typeof standingOf>>;
}

/** Saves how a held workspace stands now, and says so in its audit log. */
const saveStanding = async (
  tx: Transaction,
  { orgId, name, status, reason, was }: StandingChange,
) => {
  if (status === 'active') await giveTimeBack(tx, orgId);

  const now = { orgStatus: status, closedReason: reason };

  await tx
    .insert(entitlements)
    .values({ orgId, ...now })
    .onConflictDoUpdate({ target: entitlements.orgId, set: now });

  await recordAudit(tx, {
    action: 'organization.status_changed',
    targetType: 'organization',
    targetId: orgId,
    targetLabel: name,
    changes: { status: [was.status, status], reason: [was.reason, reason] },
  });
};

/** Opens or closes a workspace. One waiting to be removed opens only by restoring it. */
const setStatus: Workspaces['setStatus'] = async (orgId, ...[status, how]) => {
  const reason = how && 'reason' in how ? how.reason : null;

  if (reason !== null) requireReason(reason);

  const change = () =>
    withOrg(orgId, async (tx) => {
      const org = await held(tx, orgId);

      if (!org) throw noSuchWorkspace();

      if (org.deletedAt) {
        throw fail('WORKSPACE_DELETED', 'The workspace was deleted: restore it first');
      }

      const was = await standingOf(tx, orgId);

      assertState(how?.was, was.state);

      if (was.status === status && was.reason === reason) return false;

      await saveStanding(tx, { orgId, name: org.name, status, reason, was });

      return true;
    });

  await runAs(system('server console'), () =>
    withSystem('open or close a workspace', async (tx) => {
      if (await change()) await tellOwnersOfStanding(tx, orgId);
    }),
  );
  forgetEntitlements(orgId);
};

/** Closes it when it is open. Whether it did. */
const pauseIfOpen = (orgId: string, reason: string) =>
  withOrg(orgId, async (tx) => {
    const org = await held(tx, orgId);

    if (!org) return false;

    const was = await standingOf(tx, orgId);

    if (was.state !== 'active') return false;

    await saveStanding(tx, { orgId, name: org.name, status: 'suspended', reason, was });

    return true;
  });

/** Deletes it unless the server did already, which keeps its reason. Whether it did. */
const deleteUnlessDeleted = async (orgId: string, reason: string) => {
  const org = await withOrg(orgId, (tx) => held(tx, orgId));

  if (!org || (org.deletedAt && !org.deletedBy)) return false;

  return Boolean(await startWorkspaceDeletion(orgId, { now: false, reason, untold: true }));
};

const CLOSE = { pause: pauseIfOpen, delete: deleteUnlessDeleted };

const closeMany: Workspaces['closeMany'] = async (orgIds, { action, reason }) => {
  requireReason(reason);

  // Held in one order, so two calls never wait for each other's workspaces.
  const asked = [...new Set(orgIds)].toSorted();
  const changed: string[] = [];

  await runAs(system('server console'), () =>
    withSystem('close several workspaces', async (tx) => {
      await inOrder(asked, async (orgId) => {
        if (await CLOSE[action](orgId, reason)) changed.push(orgId);
      });
      await tellOwnersOfClosing(tx, changed, reason);
    }),
  );

  // Again, now that it is saved: what was read meanwhile is how it stood before.
  for (const orgId of changed) forgetEntitlements(orgId);

  return { changed, skipped: asked.filter((orgId) => !changed.includes(orgId)) };
};

/** Every workspace on this server, as an extension manages them (`ExtensionTools.workspaces`). */
export const allWorkspaces: Workspaces = {
  list: listWorkspaces,
  get: getWorkspace,
  totals: workspaceTotals,
  details: async (orgId) => ((await getWorkspace(orgId)) ? workspaceDetails(orgId) : null),
  rules: currentServerRules,
  setRules: async (next) => {
    await withSystem('change the rules', (tx) => setServerRules(tx, next));
    forgetServerRules();

    return currentServerRules();
  },
  listStorageOverrides,
  setStorageOverride,
  clearStorageOverride,
  create,
  setStatus,
  resumeEmails: async (orgId, { reason }) => {
    if (!(await getWorkspace(orgId))) throw noSuchWorkspace();

    await runAs(system('server console'), () =>
      withOrg(orgId, async (tx) => {
        if (!(await liftHalt(tx, reason))) {
          throw fail('WORKSPACE_CHANGED', 'Its emails go out: nothing holds them');
        }
      }),
    );
  },
  remove: async (orgId, how = { now: false }) => {
    if (!(await startWorkspaceDeletion(orgId, how))) throw noSuchWorkspace();
  },
  restore: async (orgId) => {
    if (!(await restoreWorkspace(orgId).catch(taken))) {
      throw fail('WORKSPACE_CHANGED', 'The workspace is not deleted');
    }
  },
  closeMany,
  refreshPlan: async (orgId) => {
    if (!(await getWorkspace(orgId))) throw noSuchWorkspace();

    forgetEntitlements(orgId);
    await refreshEntitlements(orgId);
  },
  tell: tellPluginManagers,
};
