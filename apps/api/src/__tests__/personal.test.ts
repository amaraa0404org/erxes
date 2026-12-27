import { accounts, aiUsage, users } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { allWorkspaces } from '~/modules/organizations/workspaces.service';
import { adminDb, useTestDatabase } from './db';
import { settle } from './settle';
import { fakeModel } from './fakeModel';
import { emailedToken, signUp, verifyEmail } from './people';
import { useWorkspaces } from './workspaces.fixture';

const login = { email: 'nara@example.test', fullName: 'Nara', password: 'Personal-pass-1' };

describe('one account in many workspaces', () => {
  useTestDatabase();
  const t = useWorkspaces();
  const registration = config.auth.registration;

  beforeEach(() => {
    config.auth.registration = true;
  });
  afterEach(() => {
    config.auth.registration = registration;
  });

  /** Invites an email to Acme; answers the token in the link it gets. */
  const inviteToAcme = async (email: string) => {
    const owner = await t.patAtAcme();

    await owner.api.users.invite({ email });
    await settle();

    return emailedToken(email, 'accept-invitation');
  };

  it('keeps the account after the last workspace is gone, checking each member on every request', async () => {
    const browser = t.server.browser();
    const { api } = browser;

    await signUp(api, login);

    const cookie = browser.cookie();

    // With no workspace yet there is nothing to open, and the account still works.
    await expect(api.auth.me({})).rejects.toMatchObject({ code: 'WORKSPACE_UNAVAILABLE' });
    await api.personal.update({ notifyByEmail: false });

    const { orgId } = await api.personal.create({ name: 'Lake House' });
    const here = browser.inOrg(orgId);

    expect((await here.notifications.settings({})).email).toBe(false);
    expect((await here.auth.me({})).user).toMatchObject({ role: 'owner', fullName: 'Nara' });
    expect(browser.cookie()).toBe(cookie);
    await expect(browser.inOrg(t.ids.initech).auth.me({})).rejects.toMatchObject({
      code: 'WORKSPACE_UNAVAILABLE',
    });

    await adminDb()
      .update(users)
      .set({ status: 'disabled', sessionVersion: sql`${users.sessionVersion}+1` })
      .where(eq(users.orgId, orgId));
    await expect(here.auth.me({})).rejects.toMatchObject({ code: 'WORKSPACE_UNAVAILABLE' });
    await expect(api.personal.get({})).resolves.toMatchObject({
      fullName: login.fullName,
      organizations: [],
    });
  });

  it('starts a workspace on the browser’s clock, in its country and currency', async () => {
    const browser = t.server.browser();

    await signUp(browser.api, { ...login, email: 'saraa@example.test' });

    const startedIn = async (name: string, timezone: string) => {
      const { orgId } = await browser.api.personal.create({ name, timezone });

      return browser.inOrg(orgId).organizations.current({});
    };

    expect(await startedIn('Steppe', 'Asia/Ulaanbaatar')).toMatchObject({
      timezone: 'Asia/Ulaanbaatar',
      country: 'MN',
      currency: 'MNT',
    });
    expect(await startedIn('Nowhere', 'Mars/Olympus')).toMatchObject({
      timezone: 'UTC',
      country: null,
      currency: 'USD',
    });
  });

  it('lets a person own three workspaces, or as many as their account says', async () => {
    const { api } = t.server.browser();

    await signUp(api, login);

    const limit = { status: 400, code: 'LIMIT_EXCEEDED' };
    const three = ['One', 'Two', 'Three'];

    for (const name of three) await api.personal.create({ name });

    expect(await api.personal.get({})).toMatchObject({ ownedWorkspaces: 3, workspaceLimit: 3 });
    await expect(api.personal.create({ name: 'Four' })).rejects.toMatchObject(limit);

    // Joining somebody else's doesn't count.
    const token = await inviteToAcme(login.email);

    await api.personal.join({ token });
    expect(await api.personal.get({})).toMatchObject({ ownedWorkspaces: 3 });

    await adminDb()
      .update(accounts)
      .set({ workspaceLimit: 4 })
      .where(eq(accounts.email, login.email));

    // Two at once can't both take the last place.
    const atOnce = await Promise.allSettled(
      ['Four', 'Five'].map((name) => api.personal.create({ name })),
    );

    expect(atOnce.map(({ status }) => status).toSorted()).toEqual(['fulfilled', 'rejected']);
  });

  it('invites without a password: people sign in with their own account', async () => {
    const owner = await t.patAtAcme();
    const email = 'planted@example.test';
    const refused = { status: 409, code: 'NOT_ENABLED' };

    await expect(
      owner.api.users.invite({ email, password: 'Planted-pass-1' }),
    ).rejects.toMatchObject(refused);
    await expect(
      owner.api.users.inviteMany({
        entries: [{ email: 'fine@example.test' }, { email, password: 'Planted-pass-1' }],
      }),
    ).rejects.toMatchObject(refused);
    expect((await owner.api.users.list({ limit: 100 })).data).not.toContainEqual(
      expect.objectContaining({ email: 'fine@example.test' }),
    );
  });

  it('accepts an invitation link only for the email it was sent to, once', async () => {
    const email = 'invited-account@example.test';
    const token = await inviteToAcme(email);

    expect(token.length).toBeGreaterThan(20);
    await expect(t.server.client().auth.invitation({ token })).resolves.toMatchObject({
      organization: 'Acme',
      email,
    });

    const wrong = t.server.browser().api;

    await signUp(wrong, { ...login, email: 'another-person@example.test' });
    await expect(wrong.personal.join({ token })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      message: expect.stringContaining(email) as unknown,
    });

    const invited = t.server.browser();

    await signUp(invited.api, { ...login, email });
    await expect(invited.api.personal.join({ token })).resolves.toEqual({ orgId: t.ids.acme });
    expect((await invited.inOrg(t.ids.acme).auth.me({})).user).toMatchObject({
      email,
      fullName: login.fullName,
    });
    await expect(invited.api.personal.join({ token })).rejects.toMatchObject({
      code: 'INVALID_LINK',
    });
  });

  it('never lets a link alone open an account: its email is proved like any other', async () => {
    config.auth.registration = false;

    const email = 'invited-only@example.test';
    const token = await inviteToAcme(email);
    const { api } = t.server.browser();

    // An admin who reads the email log has the link too.
    await expect(
      api.auth.acceptInvitation({ token, password: 'Taken-over-1' }),
    ).rejects.toMatchObject({ code: 'NOT_ENABLED' });
    await expect(api.personal.join({ token })).rejects.toMatchObject({ status: 401 });

    // Registration is closed, and an invited person may still sign up.
    await signUp(api, { email, fullName: 'Invited' });
    expect(await api.personal.invitations({})).toMatchObject([{ orgId: t.ids.acme }]);
    await expect(api.personal.join({ token })).resolves.toEqual({ orgId: t.ids.acme });
    expect(await api.personal.invitations({})).toEqual([]);
  });

  it('is one member of a workspace, whichever email was invited', async () => {
    const pat = await t.patEverywhere();
    const token = await inviteToAcme('pat-other@example.test');

    // Pat is signed in as pat@acme.mn: the link is for another address of theirs.
    await expect(pat.api.personal.join({ token })).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });

  it('separates personal instructions from other accounts and refuses unauthorized sources', async () => {
    const pat = await t.patEverywhere();
    const other = t.server.browser();
    await verifyEmail(other.api, 'boss@globex.mn');
    await pat.api.personal.remember({
      kind: 'skill',
      name: 'Summary',
      content: 'Use short sentences.',
    });
    const own = await pat.inOrg(t.ids.globex).personal.notes({});
    expect(own).toHaveLength(1);
    expect(await other.api.personal.notes({})).toEqual([]);
    await expect(
      pat.api.personal.send({ message: 'Summarise', organizationIds: [t.ids.initech] }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(pat.api.personal.send({ message: 'Hello' })).rejects.toMatchObject({
      code: 'NOT_CONNECTED',
    });
    await pat.api.personal.update({ notifyByEmail: false });
    expect((await pat.inOrg(t.ids.globex).notifications.settings({})).email).toBe(false);
  });
  it('answers with the Erxes AI of the workspace the person is in, until its credits run out', async () => {
    const pat = await t.patEverywhere();
    const api = pat.api.personal;

    const gateway = await fakeModel(
      (authorization) => authorization?.startsWith(`Bearer ai_${t.ids.acme}.`) ?? false,
    );

    const original = config.assistant.endpoints.erxes;
    Object.assign(config.assistant.endpoints, { erxes: gateway.url });
    config.erxes.aiToken = 'erxes-ai-token-for-personal-tests-01';

    try {
      expect(await api.get({})).toMatchObject({ erxesAi: true, assistantModel: null });
      gateway.script(() => ({ text: 'Paid by Acme', tokens: { prompt: 100, completion: 20 } }));

      const reply = await api.send({ message: 'Hello', workspaceId: t.ids.acme });

      expect(reply.messages.at(-1)?.text).toBe('Paid by Acme');

      const used = await adminDb().select().from(aiUsage).where(eq(aiUsage.conversation, reply.id));

      expect(used).toMatchObject([
        { orgId: t.ids.acme, source: 'assistant', provider: 'erxes', outputTokens: 20 },
      ]);

      // No workspace pays, or one the person is not in.
      await expect(api.send({ message: 'Hello' })).rejects.toMatchObject({ code: 'NOT_CONNECTED' });
      await expect(
        api.send({ message: 'Hello', workspaceId: t.ids.initech }),
      ).rejects.toMatchObject({ code: 'NOT_CONNECTED' });

      // Nor does a closed one, which is no longer read either.
      await allWorkspaces.setStatus(t.ids.acme, 'suspended', { reason: 'Unpaid' });

      const chats = gateway.chats().length;

      await expect(api.send({ message: 'More', workspaceId: t.ids.acme })).rejects.toMatchObject({
        code: 'NOT_CONNECTED',
      });
      await expect(
        api.send({ message: 'Who?', workspaceId: t.ids.acme, organizationIds: [t.ids.acme] }),
      ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
      expect(gateway.chats()).toHaveLength(chats);
      await allWorkspaces.setStatus(t.ids.acme, 'active');

      const buyUrl = 'https://app.example.test/billing';

      gateway.script(() => ({
        status: 402,
        error: 'Out of AI credits',
        details: { code: 'insufficient_credits', buy_url: buyUrl },
      }));
      await expect(api.send({ message: 'More', workspaceId: t.ids.acme })).rejects.toMatchObject({
        code: 'OUT_OF_AI_CREDITS',
        data: { buyUrl },
      });
    } finally {
      config.erxes.aiToken = undefined;
      Object.assign(config.assistant.endpoints, { erxes: original });
      await gateway.close();
    }
  });
  it('uses the private key for both workspaces and hides sourced history when access ends', async () => {
    const secret = 'fake-personal-model-key-123456';
    const server = await fakeModel(secret);
    const original = config.assistant.endpoints.kimi;
    Object.assign(config.assistant.endpoints, { kimi: server.url });

    try {
      const pat = await t.patEverywhere();
      const api = pat.api.personal;
      server.script(() => ({ text: 'A private answer' }));
      await api.connect({ key: 'kimi', secret });
      const vault = await api.vault({});
      expect(JSON.stringify(vault)).not.toContain(secret);
      const boss = t.server.browser();
      await verifyEmail(boss.api, 'boss@globex.mn');
      expect((await boss.api.personal.vault({})).connections).toEqual([]);

      const reply = await api.send({
        message: 'Compare',
        organizationIds: [t.ids.acme, t.ids.globex],
        lookup: 'Pat',
      });

      expect(reply.messages.at(-1)?.text).toBe('A private answer');
      const sent = JSON.stringify(server.chats());
      expect(sent).toContain('Acme');
      expect(sent).toContain('Globex');
      expect(sent).not.toContain(secret);
      expect((await pat.inOrg(t.ids.globex).personal.history({ id: reply.id })).messages).toEqual(
        reply.messages,
      );
      // Out of sight while one of them is closed.
      await allWorkspaces.setStatus(t.ids.globex, 'suspended', { reason: 'Unpaid' });
      await expect(api.history({ id: reply.id })).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
      expect(await api.threads({})).toEqual([]);
      await allWorkspaces.setStatus(t.ids.globex, 'active');
      expect(await api.threads({})).toHaveLength(1);

      await api.leave({ organizationId: t.ids.globex });
      await expect(api.history({ id: reply.id })).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
      expect(await api.threads({})).toEqual([]);
    } finally {
      Object.assign(config.assistant.endpoints, { kimi: original });
      await server.close();
    }
  });
});
