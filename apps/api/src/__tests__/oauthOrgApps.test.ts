import { auditLogs } from '@erxes/core-db';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { adminDb, useTestDatabase } from './db';
import { CONTACTS, orgApps, REDIRECT, Tokens } from './orgApps.fixture';
import { useTwoOrgs } from './support';

describe('OAuth apps an organisation makes', { timeout: 300_000 }, () => {
  useTestDatabase();

  const two = useTwoOrgs();

  const { makeApp, authorize, token, connect, renew } = orgApps(two);

  const redirectsOf = async (appId: string) =>
    (await two.owner().apiKeys.list()).data.find((key) => key.id === appId)?.redirectUris;

  it('saves its redirect address when its maker first connects it, and no one else’s', async () => {
    const app = await makeApp();
    const early = await authorize(app, two.ids.member, two.ids.org, 'c'.repeat(43));

    expect(early.status).toBe(400);
    expect(await early.json()).toMatchObject({ error: 'invalid_request' });

    const unsafe = await authorize(app, two.ids.owner, two.ids.org, 'c'.repeat(43), {
      redirect: 'http://evil.example/return',
    });

    expect(unsafe.status).toBe(400);

    const asked = await authorize(app, two.ids.owner, two.ids.org, 'c'.repeat(43));

    const request = new URL(asked.headers.get('location') ?? '', two.url('/')).searchParams.get(
      'request',
    );

    expect(await two.owner().oauthConsent.get({ request: request ?? '' })).toMatchObject({
      newRedirect: true,
      redirectHost: 'zapier.example.com',
    });
    expect(await two.owner().oauthConsent.decide({ request: request ?? '', allow: false })).toEqual(
      { redirectTo: '/' },
    );
    expect(await redirectsOf(app.id)).toEqual([]);

    await connect(app, two.ids.owner);

    expect(await redirectsOf(app.id)).toEqual([REDIRECT]);

    const elsewhere = await authorize(app, two.ids.member, two.ids.org, 'c'.repeat(43), {
      redirect: 'https://other.example.com/return',
    });

    expect(elsewhere.status).toBe(400);

    const renamed = await two.owner().apiKeys.update({
      ...CONTACTS,
      id: app.id,
      name: 'Zapier sync',
      lifetimeDays: undefined,
    });

    expect(renamed.redirectUris).toEqual([REDIRECT]);
    expect((await connect(app, two.ids.member)).consent.newRedirect).toBe(false);
  });

  it('works as the member who connects it, within the app and that member’s role', async () => {
    const app = await makeApp();

    await connect(app, two.ids.owner);

    const member = await connect(app, two.ids.member);

    expect(member.page.pathname).toBe('/connect');
    expect(member.consent).toMatchObject({
      app: 'Zapier',
      organisation: 'Acme',
      redirectHost: 'zapier.example.com',
      access: { kind: 'regular', areas: { contacts: 'write' } },
    });

    const asMember = two.client(member.tokens.access_token);
    const made = await asMember.customers.create({ firstName: 'Bold' });

    const [entry] = await adminDb()
      .select({ actorId: auditLogs.actorId })
      .from(auditLogs)
      .where(and(eq(auditLogs.action, 'customer.created'), eq(auditLogs.targetId, made.id)));

    expect(entry).toEqual({ actorId: two.ids.member });

    await expect(asMember.customers.remove({ ids: [made.id] })).rejects.toMatchObject({
      status: 403,
    });
    await expect(asMember.users.list({})).rejects.toMatchObject({ status: 403 });

    const owner = await connect(app, two.ids.owner);

    expect(
      await two.client(owner.tokens.access_token).customers.remove({ ids: [made.id] }),
    ).toEqual({ removed: 1 });

    const connected = await adminDb()
      .select({ actorId: auditLogs.actorId, targetType: auditLogs.targetType })
      .from(auditLogs)
      .where(and(eq(auditLogs.action, 'auth.app_connected'), eq(auditLogs.targetId, app.id)));

    expect(connected).toContainEqual({ actorId: two.ids.member, targetType: 'api_key' });
  });

  it('gives tokens only with the app’s secret, in the form or as Basic, and refreshes them', async () => {
    const app = await makeApp('read');

    await connect(app, two.ids.owner);

    const { form } = await connect(app, two.ids.member);

    expect((await token(form)).status).toBe(401);
    expect((await token({ ...form, client_secret: `${app.secret}x` })).status).toBe(401);

    const again = await connect(app, two.ids.member);
    const basic = `Basic ${Buffer.from(`${app.id}:${app.secret}`).toString('base64')}`;

    const refreshed = await token(
      { grant_type: 'refresh_token', refresh_token: again.tokens.refresh_token },
      { authorization: basic },
    );

    const fresh = Tokens.parse(await refreshed.json());

    await two.client(fresh.access_token).customers.list({});
    await expect(
      two.client(fresh.access_token).customers.create({ firstName: 'No' }),
    ).rejects.toMatchObject({ status: 403, code: 'KEY_NOT_ALLOWED' });
  });

  it('is not an API key, and only its own organisation’s members connect it', async () => {
    const app = await makeApp('read');

    await expect(
      two.client(`erxes_${app.id}.${app.secret}`).customers.list({}),
    ).rejects.toMatchObject({ status: 401 });

    const outsider = await authorize(app, two.ids.otherOwner, two.ids.otherOrg, 'c'.repeat(43));

    expect(outsider.status).toBe(400);
    expect(await outsider.json()).toMatchObject({ error: 'invalid_client' });

    const listed = (await two.owner().apiKeys.list()).data.find((key) => key.id === app.id);

    expect(listed).toMatchObject({ redirectUris: [], type: 'oauth' });
    expect((await two.other().apiKeys.list()).data).toEqual([]);
  });

  it('stops at once when it is revoked', async () => {
    const app = await makeApp('read');
    const { tokens } = await connect(app, two.ids.owner);

    await two.client(tokens.access_token).customers.list({});
    await two.owner().apiKeys.remove({ id: app.id });

    await expect(two.client(tokens.access_token).customers.list({})).rejects.toMatchObject({
      status: 401,
    });

    expect((await renew(app, tokens.refresh_token)).status).toBe(401);
  });

  it('takes safe redirect addresses only, and a plain key takes none', async () => {
    const rules = { ...CONTACTS, name: 'Sync' };

    await expect(
      two.owner().apiKeys.create({ ...rules, redirectUris: [REDIRECT] }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(
      two
        .owner()
        .apiKeys.create({ ...rules, type: 'oauth', redirectUris: ['http://evil.example'] }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      two.owner().apiKeys.create({ ...rules, type: 'oauth', redirectUris: ['not an address'] }),
    ).rejects.toMatchObject({ status: 400 });

    const app = await makeApp('read');

    for (const address of ['not an address', 'https://zapier.example.com/return#']) {
      const asked = await authorize(app, two.ids.owner, two.ids.org, 'c'.repeat(43), {
        redirect: address,
      });

      expect(asked.status).toBe(400);
    }

    expect(await redirectsOf(app.id)).toEqual([]);
  });
});
