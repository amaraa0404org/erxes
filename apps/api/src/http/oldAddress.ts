import { subdomainAt } from '@erxes/core-contract/oldAddresses';
import { organizations, withSystem } from '@erxes/core-db';
import type { Request } from 'express';
import { config } from '~/config';
import { atSubdomain } from '~/modules/organizations/live';

/** Whose old address a request came to: the workspace's name there. Undefined at today's address. */
export const oldNameOf = (req: Request) => subdomainAt(req.host, config.app.oldUrls);

/** The workspace with this name; undefined for a name nobody has, or a deleted workspace's. */
export const workspaceNamed = async (name: string) => {
  const [row] = await withSystem('the workspace at an old address', (tx) =>
    tx.select({ id: organizations.id }).from(organizations).where(atSubdomain(name)).limit(1),
  );

  return row?.id;
};
