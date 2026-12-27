import { extensionValues, withSystem } from '@erxes/core-db';
import { type ExtensionStore, type ExtensionTools, oidcSignIn } from '@erxes/extension';
import { and, asc, eq, sql } from 'drizzle-orm';
import { logger } from '~/logger';
import { allWorkspaces } from '~/modules/organizations/workspaces.service';
import { allWorkspacesOwnedBy, workspacesOwnedBy } from '~/modules/personal/membership';
import { ensureOwnWorkspace } from '~/modules/personal/spaces';
import { installationFacts } from '~/modules/plugins/installationFacts';
import { managedPlugins } from '~/modules/plugins/managedPlugins';

const LIST_MAX = 1000;

const storeOf = (extension: string): ExtensionStore => {
  const reason = `extension ${extension}`;

  const at = (key: string) =>
    and(eq(extensionValues.extension, extension), eq(extensionValues.key, key));

  return {
    get: async (key) => {
      const [row] = await withSystem(reason, (tx) =>
        tx.select({ value: extensionValues.value }).from(extensionValues).where(at(key)).limit(1),
      );

      return row?.value;
    },
    set: async (key, value) => {
      await withSystem(reason, (tx) =>
        tx
          .insert(extensionValues)
          .values({ extension, key, value })
          .onConflictDoUpdate({
            target: [extensionValues.extension, extensionValues.key],
            set: { value, updatedAt: sql`now()` },
          }),
      );
    },
    delete: async (key) => {
      await withSystem(reason, (tx) => tx.delete(extensionValues).where(at(key)));
    },
    take: async (key) => {
      const [row] = await withSystem(reason, (tx) =>
        tx.delete(extensionValues).where(at(key)).returning({ value: extensionValues.value }),
      );

      return row?.value;
    },
    list: (prefix) =>
      withSystem(reason, (tx) =>
        tx
          .select({ key: extensionValues.key, value: extensionValues.value })
          .from(extensionValues)
          .where(
            and(
              eq(extensionValues.extension, extension),
              sql`starts_with(${extensionValues.key}, ${prefix})`,
            ),
          )
          .orderBy(asc(extensionValues.key))
          .limit(LIST_MAX),
      ),
  };
};

/** What core gives an extension to build with. */
export const extensionTools: ExtensionTools = {
  oidcSignIn,
  workspaces: allWorkspaces,
  people: { workspacesOwnedBy, allWorkspacesOwnedBy, ensureOwnWorkspace },
  plugins: managedPlugins,
  installations: installationFacts,
  store: storeOf,
  log: logger.child({ component: 'extensions' }),
};
