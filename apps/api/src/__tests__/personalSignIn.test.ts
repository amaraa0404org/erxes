import { accountCodes, accounts, accountVerifications, newId, users } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { config } from '~/config';
import { adminDb, useTestDatabase } from './db';
import {
  codesSent,
  confirmByCode,
  emailedCode,
  repeat,
  signUp,
  verifyEmail,
  wrongCode,
} from './people';
import { PAT_ACME, SAM_INITECH, useWorkspaces } from './workspaces.fixture';

const NARA = { email: 'nara@example.test', fullName: 'Nara Bat', password: 'Personal-pass-1' };

const accountCount = async () =>
  (await adminDb().select({ id: accounts.id }).from(accounts)).length;

/** Makes every code sent so far that much older. */
const later = async (minutes: number) => {
  const age = sql`make_interval(mins => ${minutes})`;

  await adminDb()
    .update(accountCodes)
    .set({
      sentAt: sql`${accountCodes.sentAt} - ${age}`,
      windowStartedAt: sql`${accountCodes.windowStartedAt} - ${age}`,
    });
  await adminDb()
    .update(accountVerifications)
    .set({ expiresAt: sql`${accountVerifications.expiresAt} - ${age}` });
};

/** A member with Nara's email, whom Nara never heard of. */
const naraAt = (orgId: string, more: Partial<typeof users.$inferInsert>) => ({
  id: newId(),
  orgId,
  email: NARA.email,
  role: 'member',
  status: 'active' as const,
  ...more,
});

const post = (url: string, headers: Record<string, string>) =>
  fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ email: SAM_INITECH.email, password: 'x', code: '123456' }),
  });

describe('signing up and in as a person', () => {
  useTestDatabase();

  const t = useWorkspaces();
  const registration = config.auth.registration;

  beforeEach(() => {
    config.auth.registration = true;
  });
  afterEach(() => {
    config.auth.registration = registration;
    vi.useRealTimers();
  });

  it('signs up a proved email, then takes a name, and in again with the password or a code', async () => {
    const browser = t.server.browser();

    await expect(verifyEmail(browser.api, NARA.email)).resolves.toEqual({ personal: true });
    expect(await browser.api.personal.get({})).toMatchObject({
      email: NARA.email,
      fullName: null,
      hasPassword: false,
    });
    await browser.api.personal.introduce({ fullName: NARA.fullName, password: NARA.password });
    expect(await browser.api.personal.get({})).toMatchObject({
      email: NARA.email,
      fullName: NARA.fullName,
      hasPassword: true,
      twoFactor: false,
      canCreate: true,
      organizations: [],
      locked: [],
    });
    // Only once: from then on the password changes with the old one or a code.
    await expect(
      browser.api.personal.introduce({ fullName: 'Again', password: 'Another-pass-2' }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });

    await expect(
      t.server.browser().api.auth.signIn({ email: 'Nara@Example.test ', password: NARA.password }),
    ).resolves.toEqual({ personal: true });
    await adminDb().delete(accountCodes);
    await expect(verifyEmail(t.server.browser().api, NARA.email)).resolves.toEqual({
      personal: true,
    });
  });

  it('signs up without a password, and sets one later with an emailed code', async () => {
    const { api } = t.server.browser();

    await signUp(api, { email: NARA.email, fullName: NARA.fullName });
    expect((await api.personal.get({})).hasPassword).toBe(false);
    // Any password is as wrong as for an email nobody has.
    await expect(
      t.server.browser().api.auth.signIn({ email: NARA.email, password: 'Anything-1' }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect((await api.personal.security({})).confirm).toEqual({ done: false, ways: ['code'] });
    await expect(
      api.personal.confirm({ way: 'password', value: 'Anything-1' }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });

    await confirmByCode(api, NARA.email);
    await api.personal.changePassword({ newPassword: 'Chosen-pass-1' });
    expect((await api.personal.get({})).hasPassword).toBe(true);
    await expect(
      t.server.browser().api.auth.signIn({ email: NARA.email, password: 'Chosen-pass-1' }),
    ).resolves.toEqual({ personal: true });
  });

  it('takes a code once, for its own email, within ten minutes and five tries', async () => {
    const { api } = t.server.browser();
    const { email } = NARA;
    const verify = (code: string, to = email) => api.personal.verify({ email: to, code });
    const refused = { status: 400, code: 'WRONG_CODE' };

    await expect(verify('123456')).rejects.toMatchObject(refused);
    await api.personal.start({ email });

    const first = emailedCode(email);

    await expect(verify(first, 'other@example.test')).rejects.toMatchObject(refused);
    await expect(verify(wrongCode(email))).rejects.toMatchObject(refused);
    await expect(verify(first)).resolves.toEqual({ personal: true });
    await expect(verify(first)).rejects.toMatchObject(refused);

    // Expired.
    await api.personal.start({ email });
    await later(11);
    await expect(verify(emailedCode(email))).rejects.toMatchObject(refused);

    // Guessed at: the right one stops working too.
    await api.personal.start({ email });

    await repeat(5, () => expect(verify(wrongCode(email))).rejects.toMatchObject(refused));

    await expect(verify(emailedCode(email))).rejects.toMatchObject(refused);
  });

  it('sends one code per half minute and five an hour, whoever asks', async () => {
    const { api } = t.server.browser();
    const { email } = NARA;
    const before = codesSent(email);

    await api.personal.start({ email });
    await api.personal.start({ email });
    expect(codesSent(email) - before).toBe(1);

    await repeat(4, async () => {
      await later(1);
      await api.personal.start({ email });
    });

    expect(codesSent(email) - before).toBe(5);
    await later(1);
    await expect(api.personal.start({ email })).rejects.toMatchObject({
      status: 429,
      code: 'TOO_MANY_CODES',
    });
    await later(60);
    await api.personal.start({ email });
    expect(codesSent(email) - before).toBe(6);
  });

  it('answers a code request the same for known and unknown emails', async () => {
    const { api } = t.server.browser();

    expect(await api.personal.start({ email: PAT_ACME.email })).toEqual(
      await api.personal.start({ email: 'nobody@example.test' }),
    );
  });

  it('lets in only people a workspace knows once registration is closed', async () => {
    config.auth.registration = false;

    await expect(verifyEmail(t.server.browser().api, NARA.email)).rejects.toMatchObject({
      code: 'NOT_ENABLED',
      message: expect.stringContaining('invite') as unknown,
    });
    expect(await accountCount()).toBe(0);

    const pat = await t.pat();

    expect(await pat.api.personal.get({})).toMatchObject({
      canCreate: false,
      organizations: [{ name: 'Acme', userId: t.ids.patAcme }],
    });
    await expect(pat.api.personal.create({ name: 'Mine' })).rejects.toMatchObject({
      code: 'NOT_ENABLED',
    });
  });

  it('lasts while it is used, up to 30 days from signing in', async () => {
    const { api } = t.server.browser();
    const idle = t.server.browser();

    await signUp(api, NARA);
    await idle.api.auth.signIn({ email: NARA.email, password: NARA.password });
    vi.useFakeTimers({ toFake: ['Date'] });

    const useFor = (days: number) =>
      repeat(days * 4, () => {
        vi.setSystemTime(Date.now() + 6 * 3600_000);

        return api.personal.get({}).catch(() => null);
      });

    await useFor(29);
    expect((await api.personal.get({})).email).toBe(NARA.email);
    await expect(idle.api.personal.get({})).rejects.toMatchObject({ status: 401 });
    await useFor(2);
    await expect(api.personal.get({})).rejects.toMatchObject({ status: 401 });
  });

  it('refuses sign-ins another site sends', async () => {
    const evil = { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' };

    expect((await post(t.server.url('/core/v1/personal/verify'), evil)).status).toBe(403);
    expect((await post(t.server.url('/core/v1/auth/sign-in'), evil)).status).toBe(403);
    expect(
      (await post(t.server.url('/core/v1/personal/verify'), { 'sec-fetch-site': 'same-origin' }))
        .status,
    ).toBe(400);
  });

  it('says plainly when the server has no way to email', async () => {
    const { driver, smtpUrl } = config.email;

    Object.assign(config.email, { driver: 'smtp', smtpUrl: undefined });

    try {
      expect((await t.server.client().auth.setupStatus({})).signIn).toMatchObject({
        password: true,
        emailCode: false,
      });
      await expect(
        t.server.browser().api.personal.start({ email: NARA.email }),
      ).rejects.toMatchObject({ code: 'EMAIL_NOT_CONFIGURED' });
    } finally {
      Object.assign(config.email, { driver, smtpUrl });
    }
  });

  it('claims every workspace of the email at sign-in, never a support visit or a bot', async () => {
    const members = [
      naraAt(t.ids.acme, {}),
      naraAt(t.ids.globex, { isSupport: true }),
      naraAt(t.ids.initech, { status: 'disabled' }),
    ];

    await adminDb().insert(users).values(members);

    try {
      const { api } = t.server.browser();

      await expect(verifyEmail(api, NARA.email)).resolves.toEqual({ personal: true });
      expect((await api.personal.get({})).organizations.map((org) => org.name)).toEqual(['Acme']);
    } finally {
      await adminDb()
        .update(users)
        .set({ status: 'disabled', email: sql`${users.id} || '@gone.test'`, isSupport: false })
        .where(eq(users.email, NARA.email));
    }
  });
});
