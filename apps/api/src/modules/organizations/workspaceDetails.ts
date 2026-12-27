import {
  accountMembers,
  accounts,
  type Db,
  entitlements,
  organizations,
  pluginInstallations,
  plugins,
  pluginVersions,
  type Transaction,
  users,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import type { WorkspaceDetails, WorkspacePerson, WorkspacePlugin } from '@erxes/extension';
import { and, asc, eq, isNotNull, or, type SQL } from 'drizzle-orm';
import { config } from '~/config';
import { isActive, limitOf, rampMode, rampOf } from '~/modules/email/ramp';
import { windowStart, windowStats } from '~/modules/email/rampEvaluation';
import { hearsOfSending } from '~/modules/email/rampNotices';
import { accessOfPlugin, NOT_IN_PLAN } from '~/modules/plans/access';
import { installedManifest, itsVersion } from '~/modules/plugins/installedVersion';
import { accessHere } from '~/modules/plugins/pluginAccess';
import { isPerson, isTheirMember } from '~/modules/personal/membership';
import { spokenBy } from './languages';

const MB = 1024 * 1024;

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
      access: runs ? accessOfPlugin(plan ?? null, plugin) : 'off',
      stopped: runs || reason === NOT_IN_PLAN ? null : reason,
    };
  });
};

/** One workspace's owners, limits, emails and plugins: why something doesn't work there. */
export const workspaceDetails = async (orgId: string): Promise<WorkspaceDetails> => {
  const { maxTotalMb } = config.files;

  const { owners, readers } = await withSystem('the people of a workspace', async (tx) => ({
    owners: await peopleIn(tx, orgId, eq(users.role, 'owner')),
    readers: await peopleIn(tx, orgId, hearsOfSending(tx)),
  }));

  return withOrg(orgId, async (tx) => ({
    owners,
    storageLimit: maxTotalMb ? maxTotalMb * MB : null,
    emails: { ...(await emailsIn(tx)), readers },
    plugins: await pluginsIn(tx),
  }));
};
