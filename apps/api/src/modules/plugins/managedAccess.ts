import {
  type Db,
  organizations,
  pluginAccess,
  pluginAudience,
  pluginInstallations,
  plugins,
  runAs,
  system,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import type { ManagedPlugins } from '@erxes/extension';
import { and, count, eq, inArray, isNull, sql } from 'drizzle-orm';
import { oneRow } from '~/lib/rows';
import { inOrder } from '~/lib/sequence';
import { recordAudit } from '~/modules/audit/audit.service';
import { NOT_IN_PLAN } from '~/modules/plans/access';
import { turnOff } from './installations.service';
import { claimRow, keptVersions, theirs } from './managedRow';
import { accessHere } from './pluginAccess';
import { settleVersions } from './pluginVersions';

/** Which workspaces may have a plugin its extension keeps, and what it may do there. */

type PluginRow = typeof plugins.$inferSelect;

const target = [pluginAccess.orgId, pluginAccess.plugin];

/** Writes down who has it, before anybody has to ask for it. */
const keepWhereItRuns = async (tx: Db, plugin: string) => {
  const running = await tx
    .select({
      orgId: pluginInstallations.orgId,
      plugin: pluginInstallations.plugin,
      access: sql<'full'>`'full'`,
      kept: sql<boolean>`true`,
    })
    .from(pluginInstallations)
    .leftJoin(
      pluginAudience,
      and(
        eq(pluginAudience.orgId, pluginInstallations.orgId),
        eq(pluginAudience.plugin, pluginInstallations.plugin),
      ),
    )
    .where(
      and(
        eq(pluginInstallations.plugin, plugin),
        eq(pluginInstallations.status, 'active'),
        isNull(pluginAudience.plugin),
      ),
    );

  if (!running.length) return;

  await tx
    .insert(pluginAccess)
    .values(running)
    .onConflictDoUpdate({ target, set: { access: 'full', kept: true, updatedAt: sql`now()` } });
};

const limitAccess: ManagedPlugins['limitAccess'] = (publisher, name) =>
  withSystem('managed plugin', async (tx) => {
    const row = await claimRow(tx, { name, publisher });

    if (!row.needsAccess) {
      await keepWhereItRuns(tx, name);
      await tx
        .update(plugins)
        .set({ needsAccess: true, updatedAt: sql`now()` })
        .where(eq(plugins.name, name));
    }

    return oneRow(
      await tx
        .select({ kept: count() })
        .from(pluginAccess)
        .where(and(eq(pluginAccess.plugin, name), eq(pluginAccess.kept, true))),
    );
  });

const openAccess: ManagedPlugins['openAccess'] = (publisher, name) =>
  withSystem('managed plugin', async (tx) => {
    const [row] = await tx
      .update(plugins)
      .set({ needsAccess: false, updatedAt: sql`now()` })
      .where(theirs(publisher, name))
      .returning({ name: plugins.name });

    if (!row) return;

    await tx
      .delete(pluginAccess)
      .where(and(eq(pluginAccess.plugin, name), eq(pluginAccess.kept, false)));
    // Where it is off it stays so until somebody there installs it: only the reason has gone.
    await tx
      .update(pluginInstallations)
      .set({ statusReason: null, updatedAt: sql`now()` })
      .where(
        and(
          eq(pluginInstallations.plugin, name),
          eq(pluginInstallations.statusReason, NOT_IN_PLAN),
        ),
      );
  });

/** In the scope's organisation: off when it has no access, on again when that was why it is off. */
const followAccess = async (tx: Db, row: PluginRow) => {
  const [here] = await tx
    .select({
      status: pluginInstallations.status,
      statusReason: pluginInstallations.statusReason,
      access: accessHere(tx),
    })
    .from(pluginInstallations)
    .innerJoin(plugins, eq(plugins.name, pluginInstallations.plugin))
    .where(eq(pluginInstallations.plugin, row.name))
    .limit(1);

  if (here?.access === 'off' && here.status === 'active') {
    await turnOff(tx, row, NOT_IN_PLAN);
  } else if (
    here?.status === 'disabled' &&
    here.statusReason === NOT_IN_PLAN &&
    here.access !== 'off'
  ) {
    await tx
      .update(pluginInstallations)
      .set({ status: 'active', statusReason: null, updatedAt: sql`now()` })
      .where(eq(pluginInstallations.plugin, row.name));
    await recordAudit(tx, {
      action: 'plugin.installed',
      targetType: 'plugin',
      targetId: row.name,
      targetLabel: row.manifest?.title ?? row.name,
    });
  }
};

const setAccess: ManagedPlugins['setAccess'] = (publisher, name, workspaces) =>
  withSystem('managed plugin', async (tx) => {
    const [row] = await tx.select().from(plugins).where(theirs(publisher, name)).for('update');

    if (!row) return false;

    const wanted = new Map(workspaces.map(({ orgId, access }) => [orgId, access]));

    const existing = await tx
      .select({ orgId: organizations.id })
      .from(organizations)
      .where(inArray(organizations.id, [...wanted.keys()]));

    await inOrder(existing, ({ orgId }) =>
      withOrg(orgId, async (scoped) => {
        const access = wanted.get(orgId) ?? 'off';

        await scoped
          .insert(pluginAccess)
          .values({ plugin: name, access })
          .onConflictDoUpdate({
            target,
            set: { access, updatedAt: sql`now()` },
            setWhere: eq(pluginAccess.kept, false),
          });
        await runAs(system('plugin access'), () => followAccess(scoped, row));
      }),
    );
    await settleVersions(tx, name, keptVersions(row));

    return true;
  });

const accessIn: ManagedPlugins['accessIn'] = (publisher, name, orgId) =>
  withOrg(orgId, async (tx) => {
    const [row] = await tx
      .select({
        access: accessHere(tx),
        kept: sql<boolean>`${plugins.needsAccess} and coalesce(${pluginAccess.kept}, false)`,
      })
      .from(plugins)
      .leftJoin(pluginAccess, eq(pluginAccess.plugin, plugins.name))
      .where(theirs(publisher, name))
      .limit(1);

    return row ?? null;
  });

export const managedAccess = { limitAccess, openAccess, setAccess, accessIn };
