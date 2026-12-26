import { apiKeys, authTokens, users } from '@erxes/core-db';
import { and, eq, ne, sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { adminDb, useTestDatabase } from './db';
import { emailedToken, signUp } from './people';
import { settle } from './settle';
import { useWorkspaces } from './workspaces.fixture';

const NARA = { email: 'nara@example.test', fullName: 'Nara Bold' };
const DORJ = { email: 'dorj@example.test', fullName: 'Dorj Bat' };

const expire = (id: string) =>
  adminDb()
    .update(authTokens)
    .set({ expiresAt: sql`now() - interval '1 minute'` })
    .where(eq(authTokens.userId, id));

describe('inviting someone again', () => {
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

  type Browser = Awaited<ReturnType<typeof newcomer>>;

  const owner = async () => (await t.pat()).inOrg(t.ids.acme);

  type Api = Awaited<ReturnType<typeof owner>>;

  const acme = () => ({ organizationId: t.ids.acme });
  const waiting = async ({ api }: Browser) => (await api.personal.inbox({})).invitations;

  const accountOf = async (api: Api, query: string) => {
    const [person] = (await api.people.search({ query })).data;

    if (!person) throw new Error(`nobody found by ${query}`);

    return person;
  };

  const asked = (api: Api, role = 'member') => api.users.invite({ email: NARA.email, role });

  it('reuses the member who declined, by email, with the new role and a fresh invitation', async () => {
    const nara = await newcomer();
    const api = await owner();
    const { id } = await asked(api);
    const [first] = await waiting(nara);

    // The first email is out before the second one.
    await settle();
    await expect(asked(api)).rejects.toMatchObject({ code: 'TAKEN' });
    await nara.api.personal.declineInvitation(acme());
    expect(await waiting(nara)).toEqual([]);

    expect(await asked(api, 'admin')).toMatchObject({
      id,
      role: 'admin',
      status: 'invited',
      canSignIn: true,
    });

    const [again] = await waiting(nara);

    expect(again).toMatchObject({ orgId: t.ids.acme, role: 'Admin' });
    expect(Date.parse(again?.expiresAt ?? '')).toBeGreaterThan(Date.parse(first?.expiresAt ?? ''));

    await settle();
    await nara.api.personal.join({ token: emailedToken(NARA.email, 'accept-invitation') });
    expect((await nara.inOrg(t.ids.acme).auth.me({})).user).toMatchObject({ id, role: 'admin' });
  });

  it('reuses the member by username, however they were asked before, without their address', async () => {
    const nara = await newcomer();
    const api = await owner();
    const { id } = await asked(api);

    await nara.api.personal.declineInvitation(acme());

    const person = await accountOf(api, 'nara');

    expect(person.status).toBeNull();
    expect(await api.people.invite({ accountId: person.id, role: 'admin' })).toMatchObject({
      id,
      email: null,
      role: 'admin',
      status: 'invited',
    });
    expect((await accountOf(api, 'nara')).status).toBe('invited');

    await nara.api.personal.declineInvitation(acme());
    expect(await asked(api)).toMatchObject({ id, email: NARA.email, role: 'member' });

    await nara.api.personal.acceptInvitation(acme());
    expect(await api.users.get({ id })).toMatchObject({ email: NARA.email, status: 'active' });
  });

  it('invites them again among several, all or none', async () => {
    const nara = await newcomer();
    const api = await owner();
    const { id } = await asked(api);

    await nara.api.personal.declineInvitation(acme());

    const entries = [{ email: 'new@example.test' }, { email: NARA.email, role: 'admin' }];
    const { data } = await api.users.inviteMany({ entries });

    expect(data.map((row) => [row.email, row.role])).toEqual([
      ['new@example.test', 'member'],
      [NARA.email, 'admin'],
    ]);
    expect(data[1]?.id).toBe(id);
    expect(await waiting(nara)).toHaveLength(1);

    await expect(
      api.users.inviteMany({ entries: [{ email: 'other@example.test' }, { email: NARA.email }] }),
    ).rejects.toMatchObject({ code: 'TAKEN', data: { values: [NARA.email] } });
    expect((await api.users.list({ search: 'other@example' })).data).toEqual([]);
  });

  it('asks no more after three noes, whichever way, until they join', async () => {
    const nara = await newcomer();
    const api = await owner();
    const refused = { status: 400, code: 'LIMIT_EXCEEDED' };
    const { id: accountId } = await accountOf(api, 'nara');
    const { id } = await asked(api);

    await nara.api.personal.declineInvitation(acme());
    await api.people.invite({ accountId });
    await nara.api.personal.declineInvitation(acme());
    await asked(api);
    await nara.api.personal.declineInvitation(acme());

    await expect(asked(api)).rejects.toMatchObject(refused);
    await expect(api.people.invite({ accountId })).rejects.toMatchObject(refused);
    await expect(
      api.users.inviteMany({ entries: [{ email: 'new@example.test' }, { email: NARA.email }] }),
    ).rejects.toMatchObject(refused);
    expect((await accountOf(api, 'nara')).status).toBe('disabled');

    // Nor by letting the member sign in.
    await api.users.enable({ id });
    await expect(api.users.allowSignIn({ id })).rejects.toMatchObject(refused);
    expect(await waiting(nara)).toEqual([]);
  });

  it('counts the noes anew once they joined', async () => {
    const nara = await newcomer();
    const api = await owner();

    await asked(api);
    await nara.api.personal.declineInvitation(acme());
    await asked(api);
    await nara.api.personal.declineInvitation(acme());
    await asked(api);
    await nara.api.personal.acceptInvitation(acme());
    await nara.api.personal.leave(acme());
    await asked(api);
    await nara.api.personal.declineInvitation(acme());

    expect(await asked(api)).toMatchObject({ status: 'invited' });
  });

  it('invites again when the invitation ran out, by email and by username', async () => {
    const nara = await newcomer();
    const api = await owner();
    const { id } = await asked(api);

    await expire(id);
    expect(await waiting(nara)).toEqual([]);
    expect(await asked(api, 'admin')).toMatchObject({ id, role: 'admin' });
    expect(await waiting(nara)).toHaveLength(1);

    await expire(id);

    const person = await accountOf(api, 'nara');

    expect(person.status).toBeNull();
    expect(await api.people.invite({ accountId: person.id })).toMatchObject({ id });
    expect(await waiting(nara)).toHaveLength(1);
  });

  it('brings back who left or was removed as the same member, without their old keys', async () => {
    const nara = await newcomer();
    const api = await owner();
    const { id } = await asked(api, 'admin');

    await nara.api.personal.acceptInvitation(acme());
    await nara.inOrg(t.ids.acme).apiKeys.create({
      kind: 'regular',
      name: 'Old key',
      areas: { contacts: 'read' },
      lifetimeDays: 30,
    });
    await nara.api.personal.leave(acme());

    expect(await asked(api)).toMatchObject({ id, role: 'member', status: 'invited' });
    expect(await adminDb().select().from(apiKeys).where(eq(apiKeys.userId, id))).toEqual([]);

    await nara.api.personal.acceptInvitation(acme());
    await api.users.disable({ id });
    await expect(nara.inOrg(t.ids.acme).auth.me({})).rejects.toMatchObject({
      code: 'WORKSPACE_UNAVAILABLE',
    });

    const { id: accountId } = await accountOf(api, 'nara');

    expect(await api.people.invite({ accountId })).toMatchObject({ id, status: 'invited' });
    await nara.api.personal.acceptInvitation(acme());
    expect((await nara.inOrg(t.ids.acme).auth.me({})).user).toMatchObject({ id, role: 'member' });
  });

  it('lets only who manages the team bring a former member back, and an owner a former owner', async () => {
    const nara = await newcomer();
    const dorj = await newcomer(DORJ);
    const api = await owner();

    const { data: roles } = await api.roles.list({});
    const member = roles.find(({ key }) => key === 'member')?.permissions ?? [];

    const inviterRole = await api.roles.create({
      name: 'Inviter',
      permissions: [...member, 'team.invite'],
      grantablePermissions: member,
    });

    await api.users.invite({ email: DORJ.email, role: inviterRole.key });
    await dorj.api.personal.acceptInvitation(acme());

    const inviter = dorj.inOrg(t.ids.acme);
    const { id } = await asked(api);

    // A no is not a place on the team.
    await nara.api.personal.declineInvitation(acme());
    await expect(asked(inviter)).resolves.toMatchObject({ id });

    await nara.api.personal.acceptInvitation(acme());
    await api.users.disable({ id });

    await expect(asked(inviter)).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: 'team.manage' },
    });

    await api.users.enable({ id });
    await adminDb()
      .update(users)
      .set({ role: 'owner', status: 'disabled' })
      .where(eq(users.id, id));
    await adminDb().update(users).set({ role: 'admin' }).where(eq(users.email, DORJ.email));

    await expect(asked(inviter)).rejects.toMatchObject({ code: 'OWNER_ONLY' });
    await expect(asked(api)).resolves.toMatchObject({ id, role: 'member' });
  });

  it('refuses one person under two addresses in one list', async () => {
    const nara = await newcomer();
    const api = await owner();
    const { id } = await asked(api);

    await nara.api.personal.acceptInvitation(acme());
    await api.users.update({ id, email: 'nara.work@example.test' });
    await api.users.disable({ id });

    await expect(
      api.users.inviteMany({
        entries: [{ email: NARA.email }, { email: 'nara.work@example.test' }],
      }),
    ).rejects.toMatchObject({ code: 'TAKEN' });
  });
});
