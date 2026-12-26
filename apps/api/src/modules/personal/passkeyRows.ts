import { accountPasskeys, accounts, withAccount, withSystem } from '@erxes/core-db';
import { asc, eq } from 'drizzle-orm';
import { config } from '~/config';

/**
 * The host people's passkeys belong to, as browsers bind them to one: this server's own. Null where
 * they can't sign in with one: where only members do, where people sign in at a server of its own
 * (theirs belong to that host), and at a bare address or one for each workspace, which browsers
 * don't take.
 */
export const passkeyHost = () => {
  if (!config.auth.multiOrg || config.signInServer.url) return null;

  const { hostname } = new URL(config.app.url);

  return /^\[|^[\d.]+$|\{/.test(hostname) ? null : hostname;
};

/** The person's own passkeys, the first one first. */
export const listPasskeys = (accountId: string) =>
  withAccount(accountId, (tx) =>
    tx
      .select({
        id: accountPasskeys.id,
        name: accountPasskeys.name,
        createdAt: accountPasskeys.createdAt,
        lastUsedAt: accountPasskeys.lastUsedAt,
      })
      .from(accountPasskeys)
      .orderBy(asc(accountPasskeys.createdAt)),
  );

/** Whose passkey the device answered with, by the name the device knows it by. */
export const ownerOfPasskey = async (credentialId: string) => {
  const [owner] = await withSystem('whose passkey', (tx) =>
    tx
      .select({ accountId: accounts.id, email: accounts.email })
      .from(accountPasskeys)
      .innerJoin(accounts, eq(accounts.id, accountPasskeys.accountId))
      .where(eq(accountPasskeys.credentialId, credentialId))
      .limit(1),
  );

  return owner ?? null;
};
