import {
  accountMembers,
  accounts,
  type Db,
  entitlements,
  organizations,
  pluginInstallations,
  plugins,
  pluginVersions,
  supportVisits,
  type Transaction,
  users,
  withOrg,
  withSystem,
  workspaceOverrides,
} from '@erxes/core-db';
import type { WorkspaceDetails, WorkspacePerson, WorkspacePlugin } from '@erxes/extension';
import { and, asc, desc, eq, isNotNull, or, type SQL } from 'drizzle-orm';
import { isActive, limitOf, rampMode, rampOf } from '~/modules/email/ramp';
import { windowStart, windowStats } from '~/modules/email/rampEvaluation';
import { hearsOfSending } from '~/modules/email/rampNotices';
import { accessOfPlugin, NOT_IN_PLAN } from '~/modules/plans/access';
import { installedManifest, itsVersion } from '~/modules/plugins/installedVersion';
import { accessHere } from '~/modules/plugins/pluginAccess';
import { isPerson, isTheirMember } from '~/modules/personal/membership';
import { visitInProgress } from '~/modules/supportAccess/onVisit';
import { supportAccessSettings } from '~/modules/supportAccess/visits';
import { spokenBy } from './languages';
import { effectiveStorageLimitMb, overrideInForce, unpaidGraceDays } from './serverRules';

const MB = 1024 * 1024;

/** The visits shown of those in progress: one an admin, and a server has few. */
const VISITS_SHOWN = 20;

/** Those of its people who can sign in, the first one first. */
const peopleIn = async (
  system: Transaction,
  orgId: string,
  who: SQL | undefined,
): Promise<WorkspacePerson[]> => {
  const rows = await system
    .select({
      accountId: accountMembers.accountId,
      name: users.fullName,
      email: users.email,
      language: accounts.language,
      country: organizations.country,
    })
    .from(users)
    .innerJoin(organizations, and(eq(organizations.id, users.orgId), eq(organizations.id, orgId)))
    // A membership that ended, by a reset or the member being disabled, is nobody's account.
    .leftJoin(accountMembers, isTheirMember)
    .leftJoin(accounts, eq(accounts.id, accountMembers.accountId))
    .where(and(who, isPerson))
    .orderBy(asc(users.createdAt));

  return rows.flatMap(({ accountId, name, email, language, country }) =>
    email ? [{ accountId, name: name ?? '', email, language: spokenBy(language, country) }] : [],
  );
};

/** What it sends today, and what was wrong with the last emails when erxes stopped them. */
const emailsIn = async (client: Db): Promise<Omit<WorkspaceDetails['emails'], 'readers'>> => {
  const ramp = await rampOf(client);
  const paced = isActive(await rampMode(client), ramp);

  if (!paced) return { sentToday: ramp.sentToday, limit: null, halted: null };

  const { sent, bounced, complained } = await windowStats(
    client,
    windowStart(ramp, ramp.haltedAt ?? undefined),
  );

  return {
    sentToday: ramp.sentToday,
    limit: limitOf(ramp.tier),
    halted: ramp.haltedAt
      ? { since: ramp.haltedAt.toISOString(), sent, bounced, complained }
      : null,
  };
};

/** Those it installed that run, and those that something other than its own admin turned off. */
const pluginsIn = async (client: Db): Promise<WorkspacePlugin[]> => {
  const [plan] = await client.select().from(entitlements).limit(1);
  const graceDays = await unpaidGraceDays();

  const rows = await client
    .select({
      name: plugins.name,
      publisher: plugins.publisher,
      manifest: installedManifest,
      status: pluginInstallations.status,
      reason: pluginInstallations.statusReason,
      access: accessHere(client),
    })
    .from(pluginInstallations)
    .innerJoin(plugins, eq(plugins.name, pluginInstallations.plugin))
    .leftJoin(pluginVersions, itsVersion)
    .where(
      or(eq(pluginInstallations.status, 'active'), isNotNull(pluginInstallations.statusReason)),
    )
    .orderBy(asc(plugins.name));

  return rows.map(({ manifest, status, reason, ...plugin }) => {
    const title = manifest?.title ?? plugin.name;
    const runs = status === 'active';

    return {
      name: plugin.name,
      title: { en: title, mn: manifest?.translations?.mn?.[title] ?? title },
      publisher: plugin.publisher,
      access: runs ? accessOfPlugin(plan ?? null, plugin, graceDays) : 'off',
      stopped: runs || reason === NOT_IN_PLAN ? null : reason,
    };
  });
};

/** The override in force, if it has one. */
const overrideIn = async (client: Db): Promise<WorkspaceDetails['storageOverride']> => {
  const [row] = await client
    .select({
      limitMb: workspaceOverrides.storageLimitMb,
      reason: workspaceOverrides.reason,
      expiresAt: workspaceOverrides.expiresAt,
      grantedBy: workspaceOverrides.grantedBy,
    })
    .from(workspaceOverrides)
    .where(overrideInForce)
    .limit(1);

  return row ? { ...row, expiresAt: row.expiresAt.toISOString() } : null;
};

/** Whether erxes support may come in, and who is in now. */
const supportIn = async (client: Db): Promise<WorkspaceDetails['supportAccess']> => {
  const { enabled } = await supportAccessSettings(client);

  const visits = await client
    .select({
      staffName: supportVisits.staffName,
      staffEmail: supportVisits.staffEmail,
      reason: supportVisits.reason,
      endsAt: supportVisits.endsAt,
    })
    .from(supportVisits)
    .where(visitInProgress)
    .orderBy(desc(supportVisits.startedAt))
    .limit(VISITS_SHOWN);

  return {
    enabled,
    activeVisits: visits.map((visit) => ({ ...visit, endsAt: visit.endsAt.toISOString() })),
  };
};

/** One workspace's owners, limits, emails and plugins: why something doesn't work there. */
export const workspaceDetails = async (orgId: string): Promise<WorkspaceDetails> => {
  const { owners, readers } = await withSystem('the people of a workspace', async (tx) => ({
    owners: await peopleIn(tx, orgId, eq(users.role, 'owner')),
    readers: await peopleIn(tx, orgId, hearsOfSending(tx)),
  }));

  return withOrg(orgId, async (tx) => {
    const limitMb = await effectiveStorageLimitMb(tx);

    return {
      owners,
      storageLimit: limitMb === null ? null : limitMb * MB,
      storageOverride: await overrideIn(tx),
      supportAccess: await supportIn(tx),
      emails: { ...(await emailsIn(tx)), readers },
      plugins: await pluginsIn(tx),
    };
  });
};
