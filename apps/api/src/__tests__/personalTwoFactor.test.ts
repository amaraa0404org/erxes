import { accountCodes, users } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { codeAt, currentStep } from '~/modules/auth/totp';
import { adminDb, useTestDatabase } from './db';
import { emailedCode, repeat, signUp, verifyEmail } from './people';
import { PAT_GLOBEX, useWorkspaces } from './workspaces.fixture';

const NARA = { email: 'nara@example.test', fullName: 'Nara Bat', password: 'Personal-pass-1' };

/** The challenge a first step answers. */
const challengeOf = (
  answer:
    | { challenge: string }
    | { personal: true }
    | Partial<Record<'user' | 'redirect', unknown>>,
) => {
  if (!('challenge' in answer)) throw new Error('A challenge should come before the session');

  return answer.challenge;
};

describe('a second step on a person’s account', () => {
  useTestDatabase();

  const t = useWorkspaces();
  const registration = config.auth.registration;

  beforeEach(() => {
    config.auth.registration = true;
  });
  afterEach(() => {
    config.auth.registration = registration;
  });

  /** Nara, with an authenticator, on a signed-in browser. */
  const withFactor = async () => {
    const browser = t.server.browser();

    await signUp(browser.api, NARA);

    await browser.api.personal.confirm({ way: 'password', value: NARA.password });

    const { secret } = await browser.api.personal.twoFactorSetup({});

    const step = currentStep();

    const { recoveryCodes } = await browser.api.personal.twoFactorEnable({
      code: codeAt(secret, step - 1),
    });

    return { browser, secret, step, recoveryCodes };
  };

  it('is owed after a password, a code and a forgotten password alike', async () => {
    const { secret, step, recoveryCodes } = await withFactor();
    const other = t.server.browser();

    const byPassword = challengeOf(
      await other.api.auth.signIn({ email: NARA.email, password: NARA.password }),
    );

    expect(other.cookie()).toBe('');

    const check = { challenge: byPassword, code: codeAt(secret, step) };

    await expect(other.api.auth.signInTwoFactor(check)).resolves.toEqual({ personal: true });
    // A challenge is answered once, and its code never works on another one.
    await expect(t.server.browser().api.auth.signInTwoFactor(check)).rejects.toMatchObject({
      code: 'WRONG_CODE',
    });

    await adminDb().delete(accountCodes);

    const another = t.server.browser();
    const byCode = challengeOf(await verifyEmail(another.api, NARA.email));
    const recover = { challenge: byCode, recoveryCode: recoveryCodes[0] };

    await another.api.auth.signInTwoFactor(recover);
    await expect(another.api.auth.signInTwoFactor(recover)).rejects.toMatchObject({
      code: 'CHALLENGE_EXPIRED',
    });

    await adminDb().delete(accountCodes);

    const forgot = t.server.browser();
    const newPassword = 'New-factor-pass-3';

    const before = challengeOf(
      await other.api.auth.signIn({ email: NARA.email, password: NARA.password }),
    );

    const afterReset = challengeOf(await verifyEmail(forgot.api, NARA.email, { newPassword }));

    // The new password ended the challenge from before it, and used recovery codes stay used.
    await expect(
      other.api.auth.signInTwoFactor({ challenge: before, recoveryCode: recoveryCodes[1] }),
    ).rejects.toMatchObject({ code: 'CHALLENGE_EXPIRED' });
    expect(forgot.cookie()).toBe('');
    await expect(
      forgot.api.auth.signInTwoFactor({ challenge: afterReset, recoveryCode: recoveryCodes[0] }),
    ).rejects.toMatchObject({ code: 'WRONG_CODE' });
    await forgot.api.auth.signInTwoFactor({
      challenge: afterReset,
      recoveryCode: recoveryCodes[1],
    });
    expect((await forgot.api.personal.get({})).twoFactor).toBe(true);
  });

  it('is turned off and renewed only with the authenticator or a recovery code', async () => {
    const { browser, secret, step, recoveryCodes } = await withFactor();
    const { api } = browser;

    // The password they confirmed with before counts no more.
    expect(await api.personal.security({})).toMatchObject({
      twoFactor: { on: true, recoveryCodes: 10 },
      confirm: { done: false, ways: ['app', 'recovery'] },
    });
    await expect(api.personal.twoFactorDisable({})).rejects.toMatchObject({
      code: 'CONFIRM_FIRST',
    });
    await expect(
      api.personal.confirm({ way: 'password', value: NARA.password }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(api.personal.confirm({ way: 'app', value: '000000' })).rejects.toMatchObject({
      code: 'WRONG_CODE',
    });
    await api.personal.confirm({ way: 'app', value: codeAt(secret, step) });
    await expect(api.personal.twoFactorSetup({})).rejects.toMatchObject({
      code: 'ALREADY_ENABLED',
    });

    const renewed = await api.personal.twoFactorRecoveryCodes({});

    // The old recovery codes stop with the new ones, and each works once.
    const recover = (value = '') => api.personal.confirm({ way: 'recovery', value });

    await expect(recover(recoveryCodes[0])).rejects.toMatchObject({ code: 'WRONG_CODE' });
    await recover(renewed.recoveryCodes[0]);
    await expect(recover(renewed.recoveryCodes[0])).rejects.toMatchObject({ code: 'WRONG_CODE' });
    expect((await api.personal.security({})).twoFactor.recoveryCodes).toBe(9);

    await api.personal.twoFactorDisable({});
    expect(await api.personal.get({})).toMatchObject({ twoFactor: false });
    await expect(
      t.server.browser().api.auth.signIn({ email: NARA.email, password: NARA.password }),
    ).resolves.toEqual({ personal: true });
  });

  it('is set up only once they confirm', async () => {
    const { api } = t.server.browser();

    await signUp(api, NARA);
    await expect(api.personal.twoFactorSetup({})).rejects.toMatchObject({ code: 'CONFIRM_FIRST' });
    await expect(api.personal.twoFactorEnable({ code: '123456' })).rejects.toMatchObject({
      code: 'CONFIRM_FIRST',
    });
    expect((await api.personal.get({})).twoFactor).toBe(false);
  });

  it('stops after ten wrong codes, five for each sign-in', async () => {
    const { secret, step } = await withFactor();
    const { api } = t.server.browser();

    const signIn = async () =>
      challengeOf(await api.auth.signIn({ email: NARA.email, password: NARA.password }));

    const guess = (challenge: string) =>
      repeat(5, () =>
        expect(
          api.auth.signInTwoFactor({ challenge, recoveryCode: 'not-a-code' }),
        ).rejects.toMatchObject({ code: 'WRONG_CODE' }),
      );

    const code = codeAt(secret, step + 1);
    const first = await signIn();
    const second = await signIn();
    const third = await signIn();

    await guess(first);
    await expect(
      api.auth.signInTwoFactor({ challenge: first, code: codeAt(secret, step) }),
    ).rejects.toMatchObject({ code: 'CHALLENGE_EXPIRED' });
    await guess(second);
    await expect(api.auth.signInTwoFactor({ challenge: third, code })).rejects.toMatchObject({
      status: 429,
    });
  });
});

describe('workspaces of my other emails', () => {
  useTestDatabase();

  const t = useWorkspaces();

  const claimGlobex = async (api: Awaited<ReturnType<typeof t.pat>>['api']) => {
    await adminDb().delete(accountCodes);
    await api.personal.start({ email: PAT_GLOBEX.email });

    return api.personal.claim({ email: PAT_GLOBEX.email, code: emailedCode(PAT_GLOBEX.email) });
  };

  it('join my account once I prove the email', async () => {
    const pat = await t.pat();

    await expect(
      pat.api.personal.claim({ email: PAT_GLOBEX.email, code: '123456' }),
    ).rejects.toMatchObject({ code: 'WRONG_CODE' });
    expect(await claimGlobex(pat.api)).toEqual({
      added: [{ orgId: t.ids.globex, name: 'Globex' }],
      locked: [],
    });
    expect(await pat.api.workspaces.list({})).toMatchObject({
      personal: true,
      homeOrgId: t.ids.acme,
      organizations: [
        { orgId: t.ids.acme, userId: t.ids.patAcme },
        { orgId: t.ids.globex, userId: t.ids.patGlobex },
      ],
    });
    await expect(claimGlobex(pat.api)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('move from another account to the one that proves the email now', async () => {
    const globexOnly = t.server.browser();

    await verifyEmail(globexOnly.api, PAT_GLOBEX.email);
    expect((await globexOnly.api.personal.get({})).organizations).toHaveLength(1);

    const pat = await t.pat();

    await claimGlobex(pat.api);
    expect((await pat.api.personal.get({})).organizations).toHaveLength(2);
    // The other account doesn't take it back just by being open.
    expect((await globexOnly.api.personal.get({})).organizations).toEqual([]);
    expect((await pat.api.personal.get({})).organizations).toHaveLength(2);
  });

  it('ask for the member’s own second step first', async () => {
    const member = await t.patAtGlobex();

    await member.api.auth.confirm({ way: 'password', value: PAT_GLOBEX.password });

    const { secret } = await member.api.auth.twoFactorSetup({});
    const step = currentStep();

    await member.api.auth.twoFactorEnable({ code: codeAt(secret, step - 1) });

    try {
      const pat = await t.pat();
      const { added, locked } = await claimGlobex(pat.api);
      const [globex] = locked;

      if (!globex) throw new Error('Globex should be locked');
      expect(added).toEqual([]);
      expect(globex).toMatchObject({ orgId: t.ids.globex, name: 'Globex' });
      await expect(
        pat.api.personal.unlock({ ticket: globex.ticket, code: '000000' }),
      ).rejects.toMatchObject({ code: 'WRONG_CODE' });

      // The ticket is Pat's alone.
      const other = t.server.browser();

      await verifyEmail(other.api, 'boss@globex.mn');
      await expect(
        other.api.personal.unlock({ ticket: globex.ticket, code: codeAt(secret, step) }),
      ).rejects.toMatchObject({ code: 'CHALLENGE_EXPIRED' });

      await expect(
        pat.api.personal.unlock({ ticket: globex.ticket, code: codeAt(secret, step) }),
      ).resolves.toEqual({ orgId: t.ids.globex });
      expect((await pat.inOrg(t.ids.globex).auth.me({})).user.id).toBe(t.ids.patGlobex);
    } finally {
      await adminDb()
        .update(users)
        .set({ totpEnabledAt: null, totpSecretId: null })
        .where(eq(users.id, t.ids.patGlobex));
    }
  });
});
