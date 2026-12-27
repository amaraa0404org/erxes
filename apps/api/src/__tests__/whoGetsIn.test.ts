import {
  accountMembers,
  accountSessions,
  entitlements,
  newId,
  organizations,
  pluginInstallations,
  users,
} from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { MAX_SESSION_SECONDS } from '~/http/session';
import { allWorkspaces } from '~/modules/organizations/workspaces.service';
import { READ_CONTACTS } from './apiKeySupport';
import { adminDb, currentToken, useTestDatabase } from './db';
import { confirmByCode } from './people';
import { HR_SECRET } from './plugin';
import { PAT_ACME, useWorkspaces } from './workspaces.fixture';

const REFUSED = { status: 403, code: 'WORKSPACE_UNAVAILABLE' };
const SIGNED_OUT = { status: 401, code: 'UNAUTHORIZED' };
const SIGNED_OUT_OF_ALL = [SIGNED_OUT.code, SIGNED_OUT.code, SIGNED_OUT.code];

/** 'in' for a call that was let through, else the code that refused it. */
const answer = (call: Promise<unknown>) =>
  call.then(
    () => 'in',
    (error: { code?: string }) => String(error.code),
  );

type Browser = ReturnType<ReturnType<typeof useWorkspaces>['server']['browser']>;

/** What a named workspace, the first one and the person's own page answer. */
const asked = (browser: Browser, orgId: string) =>
  Promise.all([
    answer(browser.inOrg(orgId).auth.me({})),
    answer(browser.api.auth.me({})),
    answer(browser.api.personal.get({})),
  ]);

const changeSessions = (values: Partial<typeof accountSessions.$inferInsert>) =>
  adminDb().update(accountSessions).set(values);

const changeMember = (id: string, values: Partial<typeof users.$inferInsert>) =>
  adminDb().update(users).set(values).where(eq(users.id, id));

const changeWorkspace = (id: string, values: Partial<typeof organizations.$inferInsert>) =>
  adminDb().update(organizations).set(values).where(eq(organizations.id, id));

/**
 * Every check between a request and a workspace, each through HTTP: the same session works, then
 * one thing changes, and its next call is refused while the person's other workspace stays open.
 */
describe('who gets into a workspace', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useWorkspaces();

  let pat: Browser;

  beforeEach(async () => {
    pat = await t.patEverywhere();
  });

  /** Where Pat gets in now: called by name to read and to write, on their list, with no name. */
  const places = async () => {
    const globex = pat.inOrg(t.ids.globex);

    return {
      me: await answer(globex.auth.me({})),
      start: await answer(globex.start.page({})),
      read: await answer(globex.tags.list({ type: 'customer' })),
      write: await answer(globex.tags.create({ type: 'customer', name: newId() })),
      list: (await pat.api.workspaces.list({})).organizations.map((row) => row.name),
      unnamed: (await pat.api.auth.me({})).user.id,
    };
  };

  const onlyAcme = () => ({
    me: REFUSED.code,
    start: REFUSED.code,
    read: REFUSED.code,
    write: REFUSED.code,
    list: ['Acme'],
    unnamed: t.ids.patAcme,
  });

  it('is let in where they are a member, as that member', async () => {
    expect(await places()).toEqual({
      me: 'in',
      start: 'in',
      read: 'in',
      write: 'in',
      list: ['Acme', 'Globex'],
      unnamed: t.ids.patAcme,
    });
    await expect(pat.inOrg(t.ids.globex).auth.me({})).resolves.toMatchObject({
      user: { id: t.ids.patGlobex },
      organization: { id: t.ids.globex },
    });
  });

  describe('the session', () => {
    it('is needed, and has to be one core made', async () => {
      const [name] = pat.cookie().split('=');

      expect(await asked(t.server.browser(), t.ids.globex)).toEqual(SIGNED_OUT_OF_ALL);
      expect(await asked(t.server.browser(`${name}=made-up`), t.ids.globex)).toEqual(
        SIGNED_OUT_OF_ALL,
      );
      expect(await asked(t.server.browser(`${pat.cookie()}x`), t.ids.globex)).toEqual(
        SIGNED_OUT_OF_ALL,
      );
    });

    it('is over once they sign out, for a copy of its cookie too', async () => {
      const cookie = pat.cookie();

      await pat.api.auth.signOut({});
      expect(await asked(t.server.browser(cookie), t.ids.globex)).toEqual(SIGNED_OUT_OF_ALL);
    });

    it('is over once another of their browsers ends it', async () => {
      const other = await t.pat();
      const id = (await pat.api.personal.sessions({})).find((one) => one.current)?.id ?? '';

      await confirmByCode(other.api, PAT_ACME.email);
      await other.api.personal.endSession({ id });
      expect(await asked(pat, t.ids.globex)).toEqual(SIGNED_OUT_OF_ALL);
      await expect(other.api.auth.me({})).resolves.toBeDefined();
    });

    it('is over when its time is', async () => {
      await changeSessions({ expiresAt: new Date(Date.now() - 1000) });
      expect(await asked(pat, t.ids.globex)).toEqual(SIGNED_OUT_OF_ALL);
    });

    it('is over 30 days after the sign-in, however long its cookie still lasts', async () => {
      await changeSessions({
        createdAt: new Date(Date.now() - MAX_SESSION_SECONDS * 1000 - 1000),
        expiresAt: new Date(Date.now() + 3_600_000),
      });
      expect(await asked(pat, t.ids.globex)).toEqual(SIGNED_OUT_OF_ALL);
    });

    it('is none here when it was made for another site', async () => {
      await changeSessions({ app: 'another-site' });
      expect(await asked(pat, t.ids.globex)).toEqual(SIGNED_OUT_OF_ALL);
    });
  });

  describe('the member', () => {
    afterEach(() =>
      changeMember(t.ids.patGlobex, {
        status: 'active',
        canSignIn: true,
        kind: 'member',
        isSupport: false,
        role: 'member',
        sessionVersion: 1,
      }),
    );

    it.each([
      ['blocked', { status: 'disabled' }],
      ['invited, and has not accepted', { status: 'invited' }],
      ['kept on the team without sign-in', { canSignIn: false }],
      ['not a person', { kind: 'agent', canSignIn: false }],
      ['erxes support, who has a session of their own', { isSupport: true }],
      ['signed out everywhere, or their password was reset', { sessionVersion: 99 }],
    ] as const)('is refused when %s', async (_, values) => {
      await changeMember(t.ids.patGlobex, values);
      expect(await places()).toEqual(onlyAcme());
    });

    it('is refused once their account no longer holds it', async () => {
      await adminDb().delete(accountMembers).where(eq(accountMembers.userId, t.ids.patGlobex));
      expect(await places()).toEqual(onlyAcme());
    });

    it('may do what their role allows at this moment', async () => {
      const globex = pat.inOrg(t.ids.globex);

      await expect(globex.webhooks.list({})).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
      await changeMember(t.ids.patGlobex, { role: 'admin' });
      await expect(globex.webhooks.list({})).resolves.toBeDefined();
      await changeMember(t.ids.patGlobex, { role: 'member' });
      await expect(globex.webhooks.list({})).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    });

    it('is another person in every workspace: being blocked at home opens the next one', async () => {
      await changeMember(t.ids.patAcme, { status: 'disabled' });

      try {
        // No workspace named: the first they can open, as their member there.
        await expect(pat.api.auth.me({})).resolves.toMatchObject({ user: { id: t.ids.patGlobex } });
        await expect(pat.inOrg(t.ids.acme).auth.me({})).rejects.toMatchObject(REFUSED);

        await changeMember(t.ids.patGlobex, { status: 'disabled' });
        await expect(pat.api.auth.me({})).rejects.toMatchObject(REFUSED);
      } finally {
        await changeMember(t.ids.patAcme, { status: 'active' });
      }
    });
  });

  describe('the workspace', () => {
    it('lets nobody work in it from the moment it is closed, whatever they come with', async () => {
      const boss = t.server.client({ user: t.ids.globexOwner, org: t.ids.globex });
      const { key } = await boss.apiKeys.create({ ...READ_CONTACTS, name: 'A', lifetimeDays: 30 });

      await adminDb()
        .insert(pluginInstallations)
        .values({ orgId: t.ids.globex, plugin: 'hr', status: 'active' })
        .onConflictDoNothing();

      const callers = {
        person: pat.inOrg(t.ids.globex),
        owner: boss,
        member: t.server.client(await currentToken(t.ids.patGlobex, t.ids.globex)),
        key: t.server.client(key),
        plugin: t.server.client({ plugin: HR_SECRET, org: t.ids.globex }),
      };

      const all = async () => {
        const said: Record<string, string> = {};

        for (const [name, api] of Object.entries(callers))
          said[name] = await answer(
            name === 'key' ? api.customers.list({}) : api.organizations.current({}),
          );

        return said;
      };

      const each = (value: string) =>
        Object.fromEntries(Object.keys(callers).map((name) => [name, value]));

      // As another server closes it: this one has just answered them, and isn't told.
      const standing = (orgStatus: 'active' | 'suspended') =>
        adminDb()
          .insert(entitlements)
          .values({ orgId: t.ids.globex, orgStatus })
          .onConflictDoUpdate({ target: entitlements.orgId, set: { orgStatus } });

      expect(await all()).toEqual(each('in'));
      await standing('suspended');

      try {
        expect(await all()).toEqual({
          ...each('ORGANIZATION_DISABLED'),
          key: 'WORKSPACE_PAUSED',
        });
        await expect(pat.api.organizations.current({})).resolves.toBeDefined();
      } finally {
        await standing('active');
      }

      expect(await all()).toEqual(each('in'));
    });

    it('is gone from the moment it is deleted', async () => {
      await changeWorkspace(t.ids.globex, { deletedAt: new Date() });

      try {
        expect(await places()).toEqual(onlyAcme());
      } finally {
        await changeWorkspace(t.ids.globex, { deletedAt: null });
      }
    });

    it('is only ever the one the request names', async () => {
      await expect(pat.inOrg(t.ids.initech).auth.me({})).rejects.toMatchObject(REFUSED);
      await expect(pat.inOrg('no-such-org').auth.me({})).rejects.toMatchObject(REFUSED);

      // One no workspace can have, in the address.
      const odd = await fetch(t.server.url('/core/v1/auth/me?erxesOrg=%00'), {
        headers: { cookie: pat.cookie() },
      });

      expect(odd.status).toBe(403);

      // A token is for one workspace: naming another one refuses it, not moves it.
      const token = await currentToken(t.ids.patAcme, t.ids.acme);

      const me = (org: string) =>
        fetch(t.server.url('/core/v1/auth/me'), {
          headers: { ...t.server.headers(token), 'x-erxes-org': org },
        });

      expect((await me(t.ids.acme)).status).toBe(200);
      expect((await me(t.ids.globex)).status).toBe(403);
    });

    it('is never mixed up when many ask at once over the same few connections', async () => {
      const calls = Array.from({ length: 60 }, (_, index) => index);
      const { acme, globex, initech, patAcme, patGlobex } = t.ids;
      const org = [acme, globex, initech];
      const user = [patAcme, patGlobex, 'refused'];

      const answers = await Promise.all(
        calls.map((index) =>
          pat
            .inOrg(org[index % 3])
            .auth.me({})
            .then(
              (me) => (me.organization.id === org[index % 3] ? me.user.id : 'another workspace'),
              (error: { code?: string }) =>
                error.code === REFUSED.code ? 'refused' : String(error.code),
            ),
        ),
      );

      expect(answers).toEqual(calls.map((index) => user[index % 3]));
    });
  });

  describe('a token', () => {
    it('of a member stops with the member and with their session version', async () => {
      const boss = t.server.client({ user: t.ids.globexOwner, org: t.ids.globex });
      const member = t.server.client(await currentToken(t.ids.patGlobex, t.ids.globex));

      await expect(member.auth.me({})).resolves.toBeDefined();
      await boss.users.disable({ id: t.ids.patGlobex });
      await expect(member.auth.me({})).rejects.toMatchObject(SIGNED_OUT);
      // Coming back to the team doesn't bring an old token back.
      await boss.users.enable({ id: t.ids.patGlobex });
      await expect(member.auth.me({})).rejects.toMatchObject(SIGNED_OUT);
    });

    it('an agent works with opens its own workspace, until it is taken away', async () => {
      const boss = t.server.client({ user: t.ids.globexOwner, org: t.ids.globex });

      const { apiKey, key } = await boss.apiKeys.create({
        ...READ_CONTACTS,
        name: 'Agent',
        lifetimeDays: 30,
      });

      const list = async (org?: string) =>
        (
          await fetch(t.server.url('/core/v1/customers'), {
            headers: { ...t.server.headers(key), ...(org ? { 'x-erxes-org': org } : {}) },
          })
        ).status;

      expect(await list()).toBe(200);
      expect(await list(t.ids.globex)).toBe(200);
      expect(await list(t.ids.acme)).toBe(403);

      await allWorkspaces.setStatus(t.ids.globex, 'suspended', { reason: 'Unpaid' });
      expect(await list()).toBe(503);
      await allWorkspaces.setStatus(t.ids.globex, 'active');
      expect(await list()).toBe(200);

      await boss.apiKeys.remove({ id: apiKey.id });
      expect(await list()).toBe(401);
    });
  });
});
