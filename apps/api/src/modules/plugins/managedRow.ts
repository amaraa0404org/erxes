import { type Db, plugins } from '@erxes/core-db';
import { and, eq } from 'drizzle-orm';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { oneRow } from '~/lib/rows';
import { reservedName } from './plugins.service';

/**
 * Names erxes' web app uses for its own pages (`/welcome`) and words (`personal`), which a plugin's
 * name is too: its address, and where its translations are kept.
 */
const WEB_NAMES = new Set(
  `ai_team assistant auth broadcasts channels common connect contact core data home marketplace
  notifications o objects onboarding organization personal product reports server settings
  translation ui views welcome workspace`.split(/\s+/),
);

const taken = (name: string) => fail('TAKEN', `The name ${name} is taken`, { field: 'name' });

export const theirs = (publisher: string, name: string) =>
  and(eq(plugins.name, name), eq(plugins.publisher, publisher));

/** The row to write, locked: made when the name is free, refused when it is anyone else's. */
export const claimRow = async (
  tx: Db,
  { name, publisher }: { name: string; publisher: string },
) => {
  if (reservedName(name) || WEB_NAMES.has(name) || [...config.pluginKeys.values()].includes(name)) {
    throw taken(name);
  }

  await tx.insert(plugins).values({ name, publisher, audience: 'listed' }).onConflictDoNothing();

  const row = oneRow(await tx.select().from(plugins).where(eq(plugins.name, name)).for('update'));

  if (row.publisher !== publisher) throw taken(name);

  return row;
};

/** The versions to keep even while nobody runs them: the released one, then the newest. */
export const keptVersions = ({
  manifest,
  latest,
}: Pick<typeof plugins.$inferSelect, 'manifest' | 'latest'>) =>
  [manifest?.version, latest].filter((version) => version != null);
