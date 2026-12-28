import { accounts } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { useExtensions } from '~/extensions/extensions';
import { extensionTools } from '~/extensions/tools';
import { adminDb, useTestDatabase } from './db';
import { emailedToken, signUp } from './people';
import { settle } from './settle';
import { useWorkspaces } from './workspaces.fixture';

const accountOf = async (email: string) => {
  const [account] = await adminDb()
    .select({ id: accounts.id })
    .from(accounts)
    .where(eq(accounts.email, email));

  return account?.id ?? '';
};

describe('a workspace an extension asks for', () => {
  useTestDatabase();
  const t = useWorkspaces();
  const registration = config.auth.registration;

  beforeEach(() => {
    config.auth.registration = true;
  });
  afterEach(() => {
    config.auth.registration = registration;
    useExtensions([]);
  });

  it('is made once for a person who owns none', async () => {
    const email = 'first@example.test';
    const { ensureOwnWorkspace } = extensionTools.people;
    const browser = t.server.browser();
    const { api } = browser;
    const owner = await t.patAtAcme();
    const told: string[] = [];

    useExtensions([
      { name: 'company', workspaces: { created: async ({ orgId }) => void told.push(orgId) } },
    ]);
    await signUp(api, { email, fullName: 'Nara' });

    // Being in somebody else's isn't owning one.
    await owner.api.users.invite({ email });
    await settle();
    await api.personal.join({ token: emailedToken(email, 'accept-invitation') });

    const id = await accountOf(email);
    const ensure = (name = 'Nara’s') => ensureOwnWorkspace(id, { name, timezone: 'Asia/Tokyo' });

    const [first, ...others] = await Promise.all([ensure(), ensure(), ensure()]);

    expect(others).toEqual([first, first]);
    expect(await ensure('Another')).toEqual(first);
    expect(told).toEqual([first.orgId]);
    expect(await api.personal.get({})).toMatchObject({ ownedWorkspaces: 1 });

    const { user } = await browser.inOrg(first.orgId).auth.me({});

    expect(user).toMatchObject({ role: 'owner', fullName: 'Nara' });
    // The page they came for opens, not the welcome steps.
    expect(user.onboardedAt).not.toBeNull();
  });

  it('isn’t made while new workspaces are closed', async () => {
    const email = 'none@example.test';
    const { api } = t.server.browser();

    await signUp(api, { email, fullName: 'Nara' });

    const id = await accountOf(email);

    config.auth.registration = false;
    await expect(
      extensionTools.people.ensureOwnWorkspace(id, { name: 'Nara’s' }),
    ).rejects.toMatchObject({ code: 'NOT_ENABLED' });
  });
});
