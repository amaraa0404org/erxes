import { auditLogs, users } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { READ_CONTACTS } from './apiKeySupport';
import { adminDb, currentToken, useTestDatabase } from './db';
import { accountCount, eventsOf, useProfiles } from './profile.fixture';

describe('the personal profile', () => {
  useTestDatabase();

  const t = useProfiles();

  it('is made on first use from the member, once, and changes apart from the membership', async () => {
    await adminDb()
      .update(users)
      .set({ fullName: 'Pat Lee', appearance: { frameColor: 'forest' } })
      .where(eq(users.id, t.ids.patAcme));

    const pat = await t.patAtAcme();
    const [first, second] = await Promise.all([pat.api.profile.get({}), pat.api.profile.get({})]);

    expect(first).toMatchObject({
      fullName: 'Pat Lee',
      language: null,
      appearance: { frameColor: 'forest', layout: 'default' },
      notifyByEmail: true,
      assistantBody: 'circle',
      homeOrgId: t.ids.acme,
      memberships: [{ orgId: t.ids.acme, name: 'Acme', userId: t.ids.patAcme, kind: 'own' }],
    });
    expect(second).toEqual(first);
    expect(await accountCount()).toBe(1);

    const changed = await pat.api.profile.update({
      fullName: 'Pat L.',
      language: 'mn',
      timezone: 'Asia/Ulaanbaatar',
      appearance: { layout: 'sidebar' },
      notifyInBrowser: false,
      assistantColor: 'teal',
      assistantProvider: 'anthropic',
      assistantModel: 'claude-opus-5-5',
    });

    expect(changed).toMatchObject({
      fullName: 'Pat L.',
      language: 'mn',
      timezone: 'Asia/Ulaanbaatar',
      appearance: { layout: 'sidebar', frameColor: 'forest' },
      notifyInBrowser: false,
      assistantColor: 'teal',
      assistantModel: 'claude-opus-5-5',
    });

    // The membership keeps its own name and layout.
    const [member] = await adminDb()
      .select({ fullName: users.fullName, appearance: users.appearance })
      .from(users)
      .where(eq(users.id, t.ids.patAcme));

    expect(member).toEqual({ fullName: 'Pat Lee', appearance: { frameColor: 'forest' } });

    // The account's log names the fields, never the values.
    const [updated] = await eventsOf('account.updated');

    expect(updated?.metadata).toEqual({
      fields: [
        'appearance',
        'assistantColor',
        'assistantModel',
        'assistantProvider',
        'fullName',
        'language',
        'notifyInBrowser',
        'timezone',
      ],
    });
    expect(updated).toMatchObject({ actorOrgId: t.ids.acme, actorUserId: t.ids.patAcme });

    await expect(pat.api.profile.update({ assistantProvider: 'anthropic' })).rejects.toMatchObject({
      status: 400,
    });
    await expect(pat.api.profile.update({ timezone: '+08:00' })).rejects.toMatchObject({
      status: 400,
    });
  });

  it('is the same whichever organisation is selected, and never merged by linking', async () => {
    const pat = await t.linkedPat();

    await pat.api.profile.update({ fullName: 'Pat at home' });

    // Another tab working in Globex sees the home profile.
    await expect(pat.inOrg(t.ids.globex).profile.get({})).resolves.toMatchObject({
      fullName: 'Pat at home',
      homeOrgId: t.ids.acme,
    });
    await pat.inOrg(t.ids.globex).profile.update({ language: 'en' });
    expect((await pat.api.profile.get({})).language).toBe('en');

    // Signing in at Globex is its own profile: a link shares nothing by itself.
    const globex = await t.patAtGlobex();

    await expect(globex.api.profile.get({})).resolves.toMatchObject({
      fullName: null,
      language: null,
      homeOrgId: t.ids.globex,
      memberships: [{ orgId: t.ids.globex, kind: 'own' }],
    });
    expect(await accountCount()).toBe(2);
  });

  it('opens only for the browser session: not a token or an API key', async () => {
    const bearer = t.server.client(await currentToken(t.ids.patAcme, t.ids.acme));

    await expect(bearer.profile.get({})).rejects.toMatchObject({
      status: 403,
      code: 'HOME_SESSION_REQUIRED',
    });
    await expect(bearer.profile.update({ fullName: 'x' })).rejects.toMatchObject({
      code: 'HOME_SESSION_REQUIRED',
    });

    // The member's own key, even one that may read contacts, never reaches the profile.
    const pat = await t.patAtAcme();

    const { key } = await pat.api.apiKeys.create({
      ...READ_CONTACTS,
      name: 'Pat key',
      lifetimeDays: 30,
    });

    await expect(t.server.client(key).profile.get({})).rejects.toMatchObject({ status: 403 });
    await expect(t.server.client().profile.get({})).rejects.toMatchObject({ status: 401 });
    expect(await accountCount()).toBe(0);
  });

  it('shares to a linked membership on request, and gives each its own back', async () => {
    const pat = await t.linkedPat();

    await pat.api.profile.update({ fullName: 'Pat everywhere' });

    // Globex had its own profile before the share.
    const before = await t.patAtGlobex();

    await before.api.profile.update({ fullName: 'Pat at Globex' });

    await expect(
      pat.inOrg(t.ids.globex).profile.share({ organizationId: t.ids.globex }),
    ).rejects.toMatchObject({ code: 'HOME_SESSION_REQUIRED' });
    await expect(pat.api.profile.share({ organizationId: t.ids.initech })).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });

    const shared = await pat.api.profile.share({ organizationId: t.ids.globex });

    expect(shared.memberships).toEqual([
      { orgId: t.ids.acme, name: 'Acme', userId: t.ids.patAcme, kind: 'own' },
      { orgId: t.ids.globex, name: 'Globex', userId: t.ids.patGlobex, kind: 'joined' },
    ]);
    // Sharing again changes nothing.
    await expect(pat.api.profile.share({ organizationId: t.ids.globex })).resolves.toEqual(shared);

    const globex = await t.patAtGlobex();

    await expect(globex.api.profile.get({})).resolves.toMatchObject({
      fullName: 'Pat everywhere',
      homeOrgId: t.ids.globex,
    });

    // Both organisations' audit logs and the account's log record it.
    expect(await eventsOf('account.shared')).toHaveLength(1);
    expect(
      await adminDb()
        .select({ orgId: auditLogs.orgId, targetId: auditLogs.targetId })
        .from(auditLogs)
        .where(eq(auditLogs.action, 'auth.profile_shared')),
    ).toEqual(
      expect.arrayContaining([
        { orgId: t.ids.acme, targetId: t.ids.patAcme },
        { orgId: t.ids.globex, targetId: t.ids.patGlobex },
      ]),
    );

    // Globex goes back to its own profile, kept as it was.
    const back = await globex.api.profile.unshare({ organizationId: t.ids.globex });

    expect(back).toMatchObject({ fullName: 'Pat at Globex', memberships: [{ kind: 'own' }] });
    await expect(pat.api.profile.get({})).resolves.toMatchObject({
      fullName: 'Pat everywhere',
      memberships: [{ orgId: t.ids.acme }],
    });
    await expect(pat.api.profile.unshare({ organizationId: t.ids.globex })).rejects.toMatchObject({
      status: 404,
    });
  });

  it('is off for shares without CORE_MULTI_ORG, keeping them for when it is back', async () => {
    const pat = await t.linkedPat();

    await pat.api.profile.update({ fullName: 'Pat everywhere' });
    await pat.api.profile.share({ organizationId: t.ids.globex });

    const globex = await t.patAtGlobex();

    config.auth.multiOrg = false;

    try {
      await expect(globex.api.profile.get({})).resolves.toMatchObject({ fullName: null });
      await expect(pat.api.profile.share({ organizationId: t.ids.globex })).rejects.toMatchObject({
        status: 409,
        code: 'NOT_ENABLED',
      });
    } finally {
      config.auth.multiOrg = true;
    }

    await expect(globex.api.profile.get({})).resolves.toMatchObject({
      fullName: 'Pat everywhere',
    });
  });
});
