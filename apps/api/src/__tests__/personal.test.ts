import { users } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { codeAt, currentStep } from '~/modules/auth/totp';
import { loggedEmails } from '~/modules/email/email';
import { adminDb, useTestDatabase } from './db';
import { settle } from './settle';
import { fakeModel } from './fakeModel';
import { useProfiles } from './profile.fixture';
import { PAT_ACME, PAT_GLOBEX } from './workspaces.fixture';

const login = { email: 'nara@example.test', fullName: 'Nara', password: 'Personal-pass-1' };

describe('one account with independent memberships', () => {
  useTestDatabase();
  const t = useProfiles();
  const registration = config.auth.registration;
  beforeEach(() => {
    config.auth.registration = true;
  });
  afterEach(() => {
    config.auth.registration = registration;
  });
  it('requires explicit registration, never claims an existing member by email', async () => {
    const { api } = t.server.browser();
    config.auth.registration = false;
    await expect(api.personal.register(login)).rejects.toMatchObject({ code: 'NOT_ENABLED' });
    config.auth.registration = true;
    await expect(api.personal.register({ ...login, email: PAT_ACME.email })).rejects.toMatchObject({
      code: 'TAKEN',
    });
    await expect(api.personal.get({})).rejects.toMatchObject({ status: 401 });
  });
  it('keeps Profile after the last workspace is disabled and checks each member on every request', async () => {
    const browser = t.server.browser();
    const { api } = browser;
    await api.personal.register(login);
    const cookie = browser.cookie();
    await expect(api.personal.get({})).resolves.toMatchObject({
      email: login.email,
      organizations: [],
    });
    await api.personal.update({ notifyByEmail: false });
    const { orgId } = await api.personal.create({ name: 'Lake House' });
    expect((await browser.inOrg(orgId).notifications.settings({})).email).toBe(false);
    expect((await browser.inOrg(orgId).auth.me({})).user.role).toBe('owner');
    await expect(
      browser.inOrg(orgId).auth.changePassword({ newPassword: 'Workspace-secret-2' }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(api.personal.unlink({ organizationId: orgId })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
    await api.personal.link({ ...PAT_GLOBEX, currentPassword: login.password });
    expect(browser.cookie()).toBe(cookie);
    expect((await browser.inOrg(t.ids.globex).auth.me({})).user.id).toBe(t.ids.patGlobex);
    await expect(browser.inOrg(t.ids.initech).auth.me({})).rejects.toMatchObject({
      code: 'WORKSPACE_UNAVAILABLE',
    });
    await api.personal.unlink({ organizationId: t.ids.globex });
    await expect(browser.inOrg(t.ids.globex).auth.me({})).rejects.toMatchObject({
      code: 'WORKSPACE_UNAVAILABLE',
    });
    await adminDb()
      .update(users)
      .set({ status: 'disabled', sessionVersion: sql`${users.sessionVersion}+1` })
      .where(eq(users.orgId, orgId));
    await expect(browser.inOrg(orgId).auth.me({})).rejects.toMatchObject({
      code: 'WORKSPACE_UNAVAILABLE',
    });
    await expect(api.personal.get({})).resolves.toMatchObject({
      fullName: login.fullName,
      organizations: [],
    });
  });
  it('attaches an invitation only to the invited account, once', async () => {
    const email = 'invited-account@example.test';
    const owner = await t.patAtAcme();
    await owner.api.users.invite({ email });
    await settle();
    const text = loggedEmails.findLast((mail) => mail.to === email)?.text ?? '';
    const token = text.match(/accept-invitation\?token=([\w.-]+)/)?.[1] ?? '';
    expect(token.length).toBeGreaterThan(20);
    const wrong = t.server.browser().api;
    await wrong.personal.register({ ...login, email: 'another-person@example.test' });
    await expect(wrong.personal.join({ token })).rejects.toMatchObject({ code: 'INVALID_LINK' });
    const invited = t.server.browser();
    await invited.api.personal.register({ ...login, email });
    await expect(invited.api.personal.join({ token })).resolves.toEqual({ orgId: t.ids.acme });
    expect((await invited.inOrg(t.ids.acme).auth.me({})).user.email).toBe(email);
    await expect(invited.api.personal.join({ token })).rejects.toMatchObject({
      code: 'INVALID_LINK',
    });
  });
  it('separates personal instructions from other accounts and refuses unauthorized sources', async () => {
    const pat = await t.linkedPat();
    const other = await t.patAtGlobex();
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
  it('uses the private key for both workspaces and hides sourced history when access ends', async () => {
    const secret = 'fake-personal-model-key-123456';
    const server = await fakeModel(secret);
    const original = config.assistant.endpoints.kimi;
    Object.assign(config.assistant.endpoints, { kimi: server.url });

    try {
      const pat = await t.linkedPat();
      const api = pat.api.personal;
      server.script(() => ({ text: 'A private answer' }));
      await api.connect({ key: 'kimi', secret });
      const vault = await api.vault({});
      expect(JSON.stringify(vault)).not.toContain(secret);
      expect((await (await t.patAtGlobex()).api.personal.vault({})).connections).toEqual([]);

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
      await api.unlink({ organizationId: t.ids.globex });
      await expect(api.history({ id: reply.id })).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
      expect(await api.threads({})).toEqual([]);
    } finally {
      Object.assign(config.assistant.endpoints, { kimi: original });
      await server.close();
    }
  });
  it('moves a verified member to one independent account without exposing the vault to the old login', async () => {
    const pat = await t.linkedPat();
    await pat.api.personal.remember({
      name: 'Preferences',
      kind: 'memory',
      content: 'Use metric units',
    });
    const newPassword = 'Profile-account-2';
    await pat.api.personal.password({ currentPassword: PAT_ACME.password, newPassword });
    const profile = await pat.api.personal.get({});
    expect(profile.independent).toBe(true);
    expect(profile.organizations).toHaveLength(2);
    expect((await pat.inOrg(t.ids.globex).auth.me({})).user.id).toBe(t.ids.patGlobex);
    const legacy = await t.patAtAcme();
    expect(await legacy.api.personal.notes({})).toEqual([]);
    const again = t.server.browser();
    await again.api.auth.signIn({ email: PAT_ACME.email, password: newPassword });
    expect(await again.api.personal.notes({})).toHaveLength(1);
  });
  it('requires a personal second factor, rejects replay and ends all devices without losing a workspace', async () => {
    const api = t.server.browser().api;
    const details = { ...login, email: 'factor@example.test' };
    await api.personal.register(details);
    await api.personal.create({ name: 'Lake House' });
    const { secret } = await api.personal.twoFactorSetup({});
    const step = currentStep();

    const { recoveryCodes } = await api.personal.twoFactorEnable({
      code: codeAt(secret, step - 1),
    });

    expect((await api.personal.get({})).twoFactor).toBe(true);
    const other = t.server.browser().api;
    const first = await other.auth.signIn(details);

    if (!('challenge' in first)) throw new Error('A challenge should precede sign-in');
    await expect(other.personal.get({})).rejects.toMatchObject({ status: 401 });
    const code = codeAt(secret, step);
    const check = { challenge: first.challenge, code };
    await expect(other.auth.signInTwoFactor(check)).resolves.toEqual({ personal: true });
    const another = t.server.browser().api;
    await expect(another.auth.signInTwoFactor(check)).rejects.toMatchObject({ code: 'WRONG_CODE' });
    const recover = { challenge: first.challenge, recoveryCode: recoveryCodes[0] };
    await another.auth.signInTwoFactor(recover);
    await expect(another.auth.signInTwoFactor(recover)).rejects.toMatchObject({
      code: 'WRONG_CODE',
    });
    await another.personal.endSessions({});
    await expect(api.personal.get({})).rejects.toMatchObject({ status: 401 });
    await expect(other.personal.get({})).rejects.toMatchObject({ status: 401 });
    await expect(other.auth.signInTwoFactor(check)).rejects.toMatchObject({
      code: 'CHALLENGE_EXPIRED',
    });
    await other.auth.requestPasswordReset({ email: details.email });
    const text = loggedEmails.findLast((mail) => mail.to === details.email)?.text ?? '';
    const token = new URL(text.slice(text.indexOf('http'))).searchParams.get('token') ?? '';
    const password = 'New-factor-pass-3';
    const result = await other.personal.reset({ token, password });

    if (!('challenge' in result)) throw new Error('Recovery must require the second factor');
    await expect(other.personal.get({})).rejects.toMatchObject({ status: 401 });
    await other.auth.signInTwoFactor({
      challenge: result.challenge,
      recoveryCode: recoveryCodes[1],
    });
    expect((await other.personal.get({})).organizations).toHaveLength(1);
    await other.personal.twoFactorDisable({ password });
    expect((await other.personal.get({})).twoFactor).toBe(false);
  });
  it('recovers once and revokes older cookies without needing an organization', async () => {
    const { api } = t.server.browser();
    const other = t.server.browser().api;
    const details = { ...login, email: 'recover@example.test' };
    await api.personal.register(details);
    await api.personal.create({ name: 'Recovery check' });
    const before = loggedEmails.length;
    await other.auth.requestPasswordReset({ email: details.email });
    await other.auth.requestPasswordReset({ email: details.email });
    expect(loggedEmails.slice(before).filter((mail) => mail.to === details.email)).toHaveLength(1);
    const text = loggedEmails.findLast((mail) => mail.to === details.email)?.text ?? '';
    const token = new URL(text.slice(text.indexOf('http'))).searchParams.get('token') ?? '';
    const password = 'Recovered-pass-2';
    await other.personal.reset({ token, password });
    await expect(api.personal.get({})).rejects.toMatchObject({ status: 401 });
    await expect(other.personal.reset({ token, password })).rejects.toMatchObject({
      code: 'INVALID_LINK',
    });
    await expect(api.auth.signIn({ email: details.email, password })).resolves.toEqual({
      personal: true,
    });
  });
});
