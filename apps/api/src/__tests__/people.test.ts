import { emailDeliveries, notifications, rateLimits, users } from '@erxes/core-db';
import { and, eq, ne } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { loggedEmails } from '~/modules/email/email';
import { adminDb, useTestDatabase } from './db';
import { emailedToken, repeat, signUp } from './people';
import { settle } from './settle';
import { SAM_INITECH, useWorkspaces } from './workspaces.fixture';

const NARA = { email: 'secret.address@example.test', fullName: 'Nara Bold' };

describe('finding and inviting people', () => {
  useTestDatabase();
  const t = useWorkspaces();
  const registration = config.auth.registration;

  beforeEach(() => {
    config.auth.registration = true;
  });
  afterEach(async () => {
    config.auth.registration = registration;
    await adminDb()
      .delete(users)
      .where(and(eq(users.orgId, t.ids.acme), ne(users.role, 'owner')));
  });

  const newcomer = async (person = NARA) => {
    const browser = t.server.browser();

    await signUp(browser.api, person);

    return browser;
  };

  /** Pat, signed in with an account, at Acme. */
  const inviter = async () => {
    const pat = await t.pat();

    return pat.inOrg(t.ids.acme);
  };

  const find = async (api: Awaited<ReturnType<typeof inviter>>, query: string) =>
    (await api.people.search({ query })).data;

  const found = async (api: Awaited<ReturnType<typeof inviter>>, query: string) => {
    const [person] = await find(api, query);

    if (!person) throw new Error(`nobody found by ${query}`);

    return person;
  };

  it('finds people by the start of a username or a whole email, and shows neither email nor workspaces', async () => {
    await newcomer();
    await newcomer({ email: 'other@example.test', fullName: 'Nara_x' });

    const api = await inviter();

    expect((await find(api, 'nara')).map(({ username }) => username)).toEqual([
      'nara.x',
      'nara.bold',
    ]);
    expect(await find(api, '@Nara.B')).toHaveLength(1);

    const byEmail = await find(api, 'Secret.Address@example.test');

    expect(byEmail).toEqual([
      {
        id: byEmail[0]?.id,
        username: 'nara.bold',
        fullName: 'Nara Bold',
        avatarUrl: null,
        status: null,
      },
    ]);

    // Part of an address, part of a name, or a pattern finds nobody.
    for (const query of [
      'secret',
      'secret.address',
      'secret.address@example',
      'bold',
      'n_ra',
      '%%',
    ]) {
      expect(await find(api, query)).toEqual([]);
    }

    await expect(find(api, 'n')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('answers with a few people at most, and only so often', async () => {
    for (const index of Array.from({ length: 8 }, (_, i) => i)) {
      await newcomer({ email: `many${index}@example.test`, fullName: 'Many People' });
      await adminDb().delete(rateLimits);
    }

    const api = await inviter();

    expect(await find(api, 'many')).toHaveLength(6);

    await repeat(59, () => find(api, 'many'));
    await expect(find(api, 'many')).rejects.toMatchObject({ code: 'TOO_MANY_REQUESTS' });
  });

  it('is for signed-in people who may invite', async () => {
    const nara = await newcomer();
    const owner = await inviter();

    await owner.people.invite({ accountId: (await found(owner, 'nara')).id, role: 'member' });
    await nara.api.personal.acceptInvitation({ organizationId: t.ids.acme });

    const member = nara.inOrg(t.ids.acme);

    await expect(member.people.search({ query: 'pat' })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
    await expect(
      member.people.invite({ accountId: 'whoever', role: 'member' }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });

    const { api: outside } = t.server.browser();

    await expect(outside.people.search({ query: 'pat' })).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
  });

  it('keeps the address from whoever invites until the person accepts', async () => {
    // Someone no other case let in: the log keeps the address of whoever joined.
    const hidden = { email: 'never.shown@example.test', fullName: 'Tuya Dorj' };
    const tuya = await newcomer(hidden);
    const api = await inviter();
    const { id } = await found(api, 'tuya');
    const member = await api.people.invite({ accountId: id, role: 'member' });

    expect(member).toMatchObject({
      email: null,
      username: 'tuya.dorj',
      fullName: 'Tuya Dorj',
      status: 'invited',
    });

    await settle();

    // Asked for everything the workspace can see of them.
    const again = await api.people.invite({ accountId: id }).catch((error: unknown) => error);

    const changed = await api.users
      .update({ id: member.id, email: 'mine@example.test' })
      .catch((error: unknown) => error);

    const seen = JSON.stringify([
      member,
      again,
      changed,
      await api.users.list({}),
      await api.users.get({ id: member.id }),
      await api.audit.list({}),
      await api.emails.deliveries({}),
      await adminDb().select().from(emailDeliveries),
      await adminDb().select().from(notifications),
      await adminDb().select().from(users).where(eq(users.id, member.id)),
    ]);

    expect(seen).toContain(member.id);
    expect(seen).not.toContain('never.shown');
    expect(again).toMatchObject({ code: 'TAKEN', data: { field: 'accountId' } });
    expect(changed).toMatchObject({ code: 'NOT_ALLOWED' });

    // The team list can't be asked about the address either.
    expect((await api.users.list({ search: hidden.email })).data).toEqual([]);
    expect(await found(api, 'tuya')).toMatchObject({ status: 'invited' });

    // Tuya has it in their workspaces and in their mail.
    expect(await tuya.api.personal.invitations({})).toMatchObject([{ orgId: t.ids.acme }]);
    expect(loggedEmails.filter((mail) => mail.to === hidden.email)).not.toHaveLength(0);

    await tuya.api.personal.acceptInvitation({ organizationId: t.ids.acme });

    expect(await api.users.get({ id: member.id })).toMatchObject({
      email: hidden.email,
      status: 'active',
    });
    expect(await found(api, 'tuya')).toMatchObject({ status: 'active' });
  });

  it('joins from the emailed link, a new one after resending', async () => {
    const nara = await newcomer();
    const api = await inviter();

    const { id } = await api.people.invite({
      accountId: (await found(api, NARA.email)).id,
      role: 'admin',
    });

    const first = emailedToken(NARA.email, 'accept-invitation');

    await api.users.resendInvitation({ id });

    const token = emailedToken(NARA.email, 'accept-invitation');

    expect(token).not.toBe(first);
    expect(await nara.api.auth.invitation({ token })).toMatchObject({ email: NARA.email });

    await nara.api.personal.join({ token });

    expect((await nara.inOrg(t.ids.acme).auth.me({})).user).toMatchObject({
      id,
      role: 'admin',
      email: NARA.email,
    });
  });

  it('leaves no trace of the address when the person declines', async () => {
    const nara = await newcomer({ email: 'hidden.one@example.test', fullName: 'Sara Enkh' });
    const api = await inviter();

    const { id } = await api.people.invite({ accountId: (await found(api, 'sara')).id });

    await nara.api.personal.declineInvitation({ organizationId: t.ids.acme });

    expect(JSON.stringify([await api.audit.list({}), await api.users.list({})])).not.toContain(
      'hidden.one',
    );
    expect((await api.users.list({})).data.find((row) => row.id === id)?.status).not.toBe('active');
  });

  it('invites one person once, however they were asked', async () => {
    await newcomer();

    const api = await inviter();
    const { id } = await found(api, 'nara');

    await api.people.invite({ accountId: id });
    await expect(api.users.invite({ email: NARA.email })).rejects.toMatchObject({ code: 'TAKEN' });

    const other = { email: 'dorj@example.test', fullName: 'Dorj' };

    await newcomer(other);
    await api.users.invite({ email: other.email });

    const dorj = await found(api, 'dorj');

    expect(dorj.status).toBe('invited');
    await expect(api.people.invite({ accountId: dorj.id })).rejects.toMatchObject({
      code: 'TAKEN',
    });
    await expect(api.people.invite({ accountId: 'nobody-at-all' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('shows a found person’s picture, for a while, and to nobody without the link', async () => {
    const nara = await newcomer();

    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7Z0s0AAAAASUVORK5CYII=',
      'base64',
    );

    const { token, upload } = await nara.api.personal.avatarUpload({
      contentType: 'image/png',
      size: png.length,
    });

    await fetch(t.server.url(upload.url), {
      method: upload.method,
      headers: upload.headers,
      body: png,
    });
    await nara.api.personal.avatarComplete({ token });

    const pat = await t.pat();
    const { avatarUrl } = await found(pat.inOrg(t.ids.acme), 'nara');

    const answer = async (path: string, cookie = pat.cookie()) =>
      (await fetch(t.server.url(path), { headers: { cookie }, redirect: 'manual' })).status;

    const [plain = ''] = (avatarUrl ?? '').split('&preview=');

    expect(await answer(avatarUrl ?? '')).toBe(302);
    expect(await answer(plain)).toBe(404);
    expect(await answer(`${plain}&preview=99999999999999.forged`)).toBe(404);
    expect(await answer(avatarUrl ?? '', '')).toBe(401);
  });

  it('is off without accounts: one workspace invites by email', async () => {
    const owner = await t.patAtAcme();

    await expect(owner.api.people.search({ query: 'sam' })).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
    await expect(owner.api.users.invite({ email: SAM_INITECH.email })).resolves.toMatchObject({
      email: SAM_INITECH.email,
    });
  });
});
