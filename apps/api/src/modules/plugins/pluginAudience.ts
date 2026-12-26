import {
  accountMembers,
  caller,
  type Db,
  pluginAudience,
  pluginInstallations,
  plugins,
} from '@erxes/core-db';
import { and, eq, exists, or, sql } from 'drizzle-orm';
import { fromBrowser } from '~/http/access';

/** The member, when they are at their own browser: only then do they stand for their account. */
const visitingMember = () => {
  const who = caller();

  return who.type === 'user' && fromBrowser(who) && !who.support ? who.userId : null;
};

/**
 * The plugins the caller may know of in this organisation: those for everyone, and listed ones
 * where they are installed, or before that for the person the listing names. Joined to
 * `pluginInstallations`. A plugin left out answers as one that doesn't exist.
 */
export const visiblePlugins = (client: Db) => {
  const userId = visitingMember();

  const theirs = userId
    ? exists(
        client
          .select({ one: sql`1` })
          .from(accountMembers)
          .where(
            and(
              eq(accountMembers.orgId, pluginAudience.orgId),
              eq(accountMembers.userId, userId),
              eq(accountMembers.accountId, pluginAudience.accountId),
            ),
          ),
      )
    : sql`false`;

  return or(
    eq(plugins.audience, 'all'),
    exists(
      client
        .select({ one: sql`1` })
        .from(pluginAudience)
        .where(
          and(
            eq(pluginAudience.plugin, plugins.name),
            or(eq(pluginInstallations.status, 'active'), theirs),
          ),
        ),
    ),
  );
};
