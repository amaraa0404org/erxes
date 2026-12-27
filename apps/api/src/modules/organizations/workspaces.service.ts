import {
  entitlements,
  newId,
  organizations,
  runAs,
  system,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import type { Workspaces } from '@erxes/extension';
import { eq } from 'drizzle-orm';
import { fail, fromDatabase } from '~/http/errors';
import { recordAudit } from '~/modules/audit/audit.service';
import { liftHalt } from '~/modules/email/limits.service';
import { forgetEntitlements, refreshEntitlements } from '~/modules/plans/entitlements';
import { tellOwnersOfStanding } from './closingNotices';
import { restoreWorkspace, startWorkspaceDeletion } from './deletion';
import { insertOrganization } from './organizations.service';
import { assertState, standingOf } from './standing';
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

/** Opens or closes a workspace. One waiting to be removed opens only by restoring it. */
const setStatus: Workspaces['setStatus'] = async (orgId, ...[status, how]) => {
  const reason = how && 'reason' in how ? how.reason : null;

  if (reason !== null) requireReason(reason);

  const change = () =>
    withOrg(orgId, async (tx) => {
      const [org] = await tx
        .select()
        .from(organizations)
        .where(eq(organizations.id, orgId))
        .for('no key update')
        .limit(1);

      if (!org) throw noSuchWorkspace();

      if (org.deletedAt) {
        throw fail('WORKSPACE_DELETED', 'The workspace was deleted: restore it first');
      }

      const was = await standingOf(tx, orgId);

      assertState(how?.was, was.state);

      if (was.status === status && was.reason === reason) return false;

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
        targetLabel: org.name,
        changes: { status: [was.status, status], reason: [was.reason, reason] },
      });

      return true;
    });

  await runAs(system('server console'), () =>
    withSystem('open or close a workspace', async (tx) => {
      if (await change()) await tellOwnersOfStanding(tx, orgId);
    }),
  );
  forgetEntitlements(orgId);
};

/** Every workspace on this server, as an extension manages them (`ExtensionTools.workspaces`). */
export const allWorkspaces: Workspaces = {
  list: listWorkspaces,
  get: getWorkspace,
  totals: workspaceTotals,
  details: async (orgId) => ((await getWorkspace(orgId)) ? workspaceDetails(orgId) : null),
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
  refreshPlan: async (orgId) => {
    if (!(await getWorkspace(orgId))) throw noSuchWorkspace();

    forgetEntitlements(orgId);
    await refreshEntitlements(orgId);
  },
  tell: tellPluginManagers,
};
