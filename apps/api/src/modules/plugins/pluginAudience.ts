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
 * The plugins the caller may know of in this organisation: those for everyone, any that is
 * installed here, and listed ones for the person the listing names; with `byName`, also one that
 * is found only by its link. Joined to `pluginInstallations`. A plugin left out answers as one that
 * doesn't exist.
 */
export const visiblePlugins = (client: Db, { byName = false } = {}) => {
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
    byName ? eq(plugins.audience, 'link') : undefined,
    eq(pluginInstallations.status, 'active'),
    exists(
      client
        .select({ one: sql`1` })
        .from(pluginAudience)
        .where(and(eq(pluginAudience.plugin, plugins.name), theirs)),
    ),
  );
};
