import { subdomainAt } from '@erxes/core-contract/oldAddresses';
import { organizations, withSystem } from '@erxes/core-db';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { Request } from 'express';
import { config } from '~/config';
import { stillThere } from '~/modules/organizations/live';

/** Whose old address a request came to: the workspace's name there. Undefined at today's address. */
export const oldNameOf = (req: Request) => subdomainAt(req.host, config.app.oldUrls);

/** Whose old address this one is, by its scheme too; undefined for any other. */
export const oldNameIn = (address: string) => {
  const url = URL.parse(address);
  const patterns = config.app.oldUrls.filter((old) => URL.parse(old)?.protocol === url?.protocol);

  return url ? subdomainAt(url.host, patterns) : undefined;
};

/**
 * The workspace with this name, or the last one that had it, until its last day: its page says it
 * is deleted. Undefined for a name nobody has.
 */
export const workspaceNamed = async (name: string) => {
  const [row] = await withSystem('the workspace at an old address', (tx) =>
    tx
      .select({ id: organizations.id })
      .from(organizations)
      .where(and(eq(sql`lower(${organizations.subdomain})`, name.toLowerCase()), stillThere))
      .orderBy(desc(isNull(organizations.deletedAt)), desc(organizations.deletedAt))
      .limit(1),
  );

  return row?.id;
};
