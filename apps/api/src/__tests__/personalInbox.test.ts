import { authTokens, notifications, organizations, plugins, users } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { useExtensions } from '~/extensions/extensions';
import { config } from '~/config';
import { adminDb, useTestDatabase } from './db';
import { NARA, notify, ownSignInAt } from './inbox.fixture';
import { emailedToken, signUp } from './people';
import { settle } from './settle';
import type { CoreClient } from './support';
import { useWorkspaces } from './workspaces.fixture';

const unreadIn = async (api: CoreClient) =>
  Object.fromEntries(
    (await api.personal.inbox({})).workspaces.map((row) => [row.name, row.unread]),
  );

const invitations = async (api: CoreClient) => (await api.personal.inbox({})).invitations;

describe('a person’s notifications in every workspace', () => {
  useTestDatabase();
  const t = useWorkspaces();
  const registration = config.auth.registration;

  beforeEach(() => {
    config.auth.registration = true;
  });
  afterEach(async () => {
    config.auth.registration = registration;
    useExtensions([]);
    await adminDb().delete(notifications);
    await adminDb().delete(authTokens);
    await adminDb().delete(users).where(eq(users.email, NARA.email));
  });

  type Extra = Parameters<typeof notify>[3];

  const toPatAtAcme = (title: string, extra?: Extra, count?: number) =>
    notify(t.ids.acme, t.ids.patAcme, title, extra, count);

  const toPatAtGlobex = (title: string, extra?: Extra, count?: number) =>
    notify(t.ids.globex, t.ids.patGlobex, title, extra, count);

  /** Pat, Acme's owner, invites an email there. */
  const inviteToAcme = async (email: string) => {
    const owner = await t.patAtAcme();
    const member = await owner.api.users.invite({ email });

    await settle();

    return { owner, member };
  };

  const nara = async () => {
    const browser = t.server.browser();

    await signUp(browser.api, NARA);

    return browser;
  };

  it('are apart by workspace, with who sent each, and nobody else’s', async () => {
    await toPatAtAcme('From Acme');
    await toPatAtGlobex('From the boss', { actorType: 'user', actorId: t.ids.globexOwner });
    await notify(t.ids.globex, t.ids.globexOwner, 'For the boss only');
    await adminDb()
      .update(users)
      .set({ fullName: 'Bold', avatarUrl: 'https://pictures.example/bold.png' })
      .where(eq(users.id, t.ids.globexOwner));

    const { api } = await t.patEverywhere();
    const { workspaces } = await api.personal.inbox({});

    expect(workspaces).toMatchObject([
      {
        orgId: t.ids.acme,
        name: 'Acme',
        unread: 1,
        notifications: [{ orgId: t.ids.acme, title: 'From Acme', actorName: null }],
      },
      {
        orgId: t.ids.globex,
        unread: 1,
        notifications: [
          {
            title: 'From the boss',
            actorName: 'Bold',
            actorAvatarUrl: 'https://pictures.example/bold.png',
          },
        ],
      },
    ]);
    expect(JSON.stringify(workspaces)).not.toContain('For the boss only');

    // Nor in the pages of one workspace, or in one of somebody else's.
    const page = await api.personal.notifications({ organizationId: t.ids.globex });

    expect(page.data.map((row) => row.title)).toEqual(['From the boss']);
    await expect(
      api.personal.notifications({ organizationId: t.ids.initech }),
    ).rejects.toMatchObject({ status: 403, code: 'WORKSPACE_UNAVAILABLE' });
    await expect(
      api.personal.notificationSources({ organizationId: t.ids.initech }),
    ).rejects.toMatchObject({ code: 'WORKSPACE_UNAVAILABLE' });
  });

  it('answer with the newest ten, filtered, and page through the rest', async () => {
    await toPatAtAcme('Read', { readAt: new Date() }, 12);
    await toPatAtAcme('Old and unread', { createdAt: new Date(Date.now() - 86_400_000) }, 3);
    await toPatAtAcme('Important', {
      priority: 'high',
      createdAt: new Date(Date.now() - 2 * 86_400_000),
    });

    const { api } = await t.pat();
    const all = await api.personal.inbox({});
    const unread = await api.personal.inbox({ unread: 'true' });
    const important = await api.personal.inbox({ priority: 'high' });

    expect(all.workspaces[0]?.notifications).toHaveLength(10);
    expect(all.workspaces[0]?.unread).toBe(4);
    expect(unread.workspaces[0]?.notifications).toHaveLength(4);
    expect(important.workspaces[0]?.notifications.map((row) => row.title)).toEqual(['Important']);

    const organizationId = t.ids.acme;
    const first = await api.personal.notifications({ organizationId, limit: 10 });

    const second = await api.personal.notifications({
      organizationId,
      limit: 10,
      cursor: first.pageInfo.endCursor ?? '',
    });

    expect(first).toMatchObject({ totalCount: 16, pageInfo: { hasNextPage: true } });
    expect(second.data).toHaveLength(6);
    expect(new Set([...first.data, ...second.data].map((row) => row.id)).size).toBe(16);
  });

  it('count up to a hundred unread', async () => {
    await toPatAtAcme('Many', {}, 130);

    const { api } = await t.pat();

    expect(await unreadIn(api)).toEqual({ Acme: 100 });
  });

  it('are marked read by some, by workspace or all, and never someone else’s', async () => {
    const [one = ''] = await toPatAtAcme('One');
    await toPatAtAcme('Two');
    await toPatAtGlobex('Three', {}, 2);
    const [boss = ''] = await notify(t.ids.globex, t.ids.globexOwner, 'For the boss');

    const { api } = await t.patEverywhere();

    expect(await api.personal.readNotifications({ ids: [one, boss] })).toEqual({ updated: 1 });
    expect(await unreadIn(api)).toEqual({ Acme: 1, Globex: 2 });

    await api.personal.readNotifications({ ids: [one], read: false });
    expect(await unreadIn(api)).toEqual({ Acme: 2, Globex: 2 });

    await api.personal.readNotifications({ organizationId: t.ids.globex });
    expect(await unreadIn(api)).toEqual({ Acme: 2, Globex: 0 });

    expect(await api.personal.readNotifications({})).toEqual({ updated: 2 });
    expect(await unreadIn(api)).toEqual({ Acme: 0, Globex: 0 });

    await expect(
      api.personal.readNotifications({ organizationId: t.ids.initech }),
    ).rejects.toMatchObject({ code: 'WORKSPACE_UNAVAILABLE' });

    const [kept] = await adminDb().select().from(notifications).where(eq(notifications.id, boss));

    expect(kept?.readAt).toBeNull();
  });

  it('are removed one by one, only by whose they are', async () => {
    const [mine = ''] = await toPatAtGlobex('Mine');
    const [boss = ''] = await notify(t.ids.globex, t.ids.globexOwner, 'For the boss');
    const { api } = await t.patEverywhere();
    const organizationId = t.ids.globex;

    await api.personal.removeNotification({ organizationId, id: mine });
    await expect(
      api.personal.removeNotification({ organizationId, id: boss }),
    ).rejects.toMatchObject({ status: 404 });

    // Another workspace's id with a workspace of theirs.
    const [acme = ''] = await toPatAtAcme('At Acme');

    await expect(
      api.personal.removeNotification({ organizationId, id: acme }),
    ).rejects.toMatchObject({ status: 404 });
    expect((await adminDb().select().from(notifications)).map((row) => row.id).toSorted()).toEqual(
      [acme, boss].toSorted(),
    );
  });

  it('come with the plugin’s name, icon and words in the person’s language', async () => {
    await adminDb().insert(plugins).values({ name: 'sales' }).onConflictDoNothing();
    await adminDb()
      .update(plugins)
      .set({
        manifest: {
          title: 'Sales',
          version: '1.0.0',
          scopes: [],
          frame: {
            url: 'https://sales.example',
            pages: [{ path: '/', title: 'Deals', icon: 'briefcase' }],
          },
          translations: {
            mn: { Sales: 'Борлуулалт', 'Deal {{name}} won': '{{name}} хэлцэл амжилттай' },
          },
        },
      })
      .where(eq(plugins.name, 'sales'));

    const deal = { source: 'sales', kind: 'sales.deal.won', actorType: 'plugin' as const };

    await toPatAtAcme('Deal Lake won', {
      ...deal,
      data: { text: { title: 'Deal {{name}} won', values: { name: 'Lake' } } },
    });

    const { api } = await t.pat();

    const read = async (language: 'en' | 'mn') =>
      (await api.personal.inbox({ language })).workspaces[0]?.notifications[0];

    expect(await read('mn')).toMatchObject({
      title: 'Lake хэлцэл амжилттай',
      pluginName: 'Борлуулалт',
      pluginIcon: 'briefcase',
    });
    expect(await read('en')).toMatchObject({ title: 'Deal Lake won', pluginName: 'Sales' });

    const { data } = await api.personal.notificationSources({ organizationId: t.ids.acme });

    expect(data[0]).toEqual({ source: 'core', name: null, icon: null, unread: 0 });
    expect(data).toContainEqual({
      source: 'sales',
      name: 'Sales',
      icon: 'briefcase',
      unread: 1,
    });
  });

  it('stop when the member is disabled, removed or signed out there', async () => {
    await toPatAtGlobex('Still here');

    const { api } = await t.patEverywhere();
    const names = async () => (await api.personal.inbox({})).workspaces.map((row) => row.name);

    expect(await names()).toEqual(['Acme', 'Globex']);

    const atGlobex = eq(users.id, t.ids.patGlobex);

    await adminDb().update(users).set({ status: 'disabled' }).where(atGlobex);
    expect(await names()).toEqual(['Acme']);

    await adminDb()
      .update(users)
      .set({ status: 'active', sessionVersion: sql`${users.sessionVersion} + 1` })
      .where(atGlobex);
    expect(await names()).toEqual(['Acme']);
    expect(await api.personal.readNotifications({})).toEqual({ updated: 0 });

    // The session itself.
    await api.auth.signOut({});
    await expect(api.personal.inbox({})).rejects.toMatchObject({ status: 401 });
  });

  it('leave out a workspace that asks for its own sign-in', async () => {
    useExtensions([ownSignInAt(() => t.ids.globex)]);
    await toPatAtGlobex('Behind the company’s door');

    const { api } = await t.patEverywhere();

    expect((await api.personal.inbox({})).workspaces.map((row) => row.name)).toEqual(['Acme']);
    await expect(
      api.personal.notifications({ organizationId: t.ids.globex }),
    ).rejects.toMatchObject({ code: 'WORKSPACE_UNAVAILABLE' });
  });

  it('bring an invitation, to the one invited only, until it is answered', async () => {
    const them = await nara();

    await adminDb()
      .update(organizations)
      .set({ logoUrl: 'https://pictures.example/acme.png' })
      .where(eq(organizations.id, t.ids.acme));
    await inviteToAcme(NARA.email);

    const other = await t.patEverywhere();

    expect(await invitations(them.api)).toMatchObject([
      {
        orgId: t.ids.acme,
        organization: 'Acme',
        logoUrl: 'https://pictures.example/acme.png',
        role: 'Member',
        inviter: 'pat@acme.mn',
      },
    ]);
    expect(await invitations(other.api)).toEqual([]);

    await them.api.personal.declineInvitation({ organizationId: t.ids.acme });
    expect(await invitations(them.api)).toEqual([]);

    // Invited again, they join.
    await inviteToAcme(NARA.email);
    expect(await invitations(them.api)).toMatchObject([{ orgId: t.ids.acme }]);
    await them.api.personal.acceptInvitation({ organizationId: t.ids.acme });

    const after = await them.api.personal.inbox({});

    expect(after.invitations).toEqual([]);
    expect(after.workspaces.map((row) => row.name)).toEqual(['Acme']);
  });

  it('lose an invitation that was withdrawn or is over', async () => {
    const them = await nara();
    const { owner, member } = await inviteToAcme(NARA.email);
    const count = async () => (await them.api.personal.inbox({})).invitations.length;

    expect(emailedToken(NARA.email, 'accept-invitation')).not.toBe('');
    expect(await count()).toBe(1);

    await adminDb()
      .update(authTokens)
      .set({ expiresAt: new Date(Date.now() - 1000) });
    expect(await count()).toBe(0);

    await adminDb()
      .update(authTokens)
      .set({ expiresAt: new Date(Date.now() + 86_400_000) });
    expect(await count()).toBe(1);

    await owner.api.users.disable({ id: member.id });
    expect(await count()).toBe(0);
  });
});
