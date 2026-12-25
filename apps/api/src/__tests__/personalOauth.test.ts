import { newId, oauthClients } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { adminDb, useTestDatabase } from './db';
import { useWorkspaces } from './workspaces.fixture';

const REDIRECT = 'http://127.0.0.1:4321/callback';

describe('connecting an app as a person with several workspaces', () => {
  useTestDatabase();

  const t = useWorkspaces();
  const clientId = newId();

  beforeAll(() =>
    adminDb()
      .insert(oauthClients)
      .values({ id: clientId, name: 'Desktop app', redirectUris: [REDIRECT] }),
  );
  afterAll(() => adminDb().delete(oauthClients).where(eq(oauthClients.id, clientId)));

  const authorize = async (cookie: string, org?: string) => {
    const query = new URLSearchParams({
      client_id: clientId,
      redirect_uri: REDIRECT,
      response_type: 'code',
      code_challenge: 'c'.repeat(43),
      code_challenge_method: 'S256',
      state: 'abc',
      ...(org ? { erxesOrg: org } : {}),
    });

    const response = await fetch(t.server.url(`/core/v1/oauth/authorize?${query.toString()}`), {
      redirect: 'manual',
      headers: cookie ? { cookie } : {},
    });

    return {
      status: response.status,
      page: new URL(response.headers.get('location') ?? '/none', 'http://erxes.test'),
    };
  };

  it('asks which workspace the app is for, then for consent there', async () => {
    const pat = await t.patEverywhere();
    const asked = await authorize(pat.cookie());
    const next = asked.page.searchParams.get('next') ?? '';

    expect(asked.page.pathname).toBe('/connect');
    expect(next).toMatch(/^\/core\/v1\/oauth\/authorize\?client_id=/);
    expect((await authorize(pat.cookie(), t.ids.globex)).page.pathname).toBe(
      `/o/${t.ids.globex}/connect`,
    );
    expect((await authorize(pat.cookie(), t.ids.initech)).status).toBe(400);
  });

  it('goes straight to consent with one workspace, and to signing in with no session', async () => {
    const pat = await t.pat();

    expect((await authorize(pat.cookie())).page.pathname).toBe(`/o/${t.ids.acme}/connect`);
    expect((await authorize('')).page.pathname).toBe('/sign-in');
  });
});
