import { accountEvents, accountMembers, accounts } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { afterEach } from 'vite-plus/test';
import { adminDb } from './db';
import { PAT_GLOBEX, useWorkspaces } from './workspaces.fixture';

/** What the personal accounts' own logs say about one action. */
export const eventsOf = async (action: string) =>
  (await adminDb().select().from(accountEvents)).filter((event) => event.action === action);

/** How many accounts exist, whoever they belong to. */
export const accountCount = async () =>
  (await adminDb().select({ id: accounts.id }).from(accounts)).length;

/** The member's bindings as stored. */
export const bindingsOf = (userId: string) =>
  adminDb().select().from(accountMembers).where(eq(accountMembers.userId, userId));

/**
 * The linked-workspaces fixture with personal profiles: each case starts with no account, and
 * `patAtGlobex()` is a browser signed in as Pat's Globex member itself.
 */
export const useProfiles = () => {
  const t = useWorkspaces();

  afterEach(async () => {
    await adminDb().delete(accountMembers);
    await adminDb().delete(accounts);
  });

  const patAtGlobex = async (password = PAT_GLOBEX.password) => {
    const browser = t.server.browser();

    await browser.api.auth.signIn({ email: PAT_GLOBEX.email, password, subdomain: 'globex' });

    return browser;
  };

  return { ...t, patAtGlobex };
};
