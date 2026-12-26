import { accountSessions, accountVerifications } from '@erxes/core-db';
import { eq, like, sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { randomToken, sha256 } from '~/lib/crypto';
import { codeAt, currentStep } from '~/modules/auth/totp';
import { adminDb, useTestDatabase } from './db';
import { confirmByCode, emailedCode, repeat, signUp, wrongCode } from './people';
import type { CoreClient } from './support';
import { PAT_ACME, useWorkspaces } from './workspaces.fixture';

const NARA = { email: 'nara@example.test', fullName: 'Nara Bat', password: 'Personal-pass-1' };

const FIRST = { code: 'CONFIRM_FIRST', status: 403 };

const byPassword = (api: CoreClient, value = NARA.password) =>
  api.personal.confirm({ way: 'password', value });

/** Every call that changes how a person signs in, as anybody may make it without the page. */
const changes = (api: CoreClient) => [
  () => api.personal.changePassword({ newPassword: 'Taken-over-1' }),
  () => api.personal.twoFactorSetup({}),
  () => api.personal.twoFactorEnable({ code: '123456' }),
  () => api.personal.twoFactorDisable({}),
  () => api.personal.twoFactorRecoveryCodes({}),
  () => api.personal.disconnectMethod({ method: 'google' }),
  () => api.personal.endSession({ id: 'any' }),
  () => api.personal.signOutOthers({}),
];

describe('confirming it is me', () => {
  useTestDatabase();

  const t = useWorkspaces();
  const registration = config.auth.registration;

  beforeEach(() => {
    config.auth.registration = true;
  });
  afterEach(() => {
    config.auth.registration = registration;
  });

  const nara = async () => {
    const browser = t.server.browser();

    await signUp(browser.api, NARA);

    return browser;
  };

  const signIn = async () => {
    const browser = t.server.browser();

    await browser.api.auth.signIn({ email: NARA.email, password: NARA.password });

    return browser;
  };

  it('comes before every change to how a person signs in, and lasts ten minutes', async () => {
    const { api } = await nara();

    for (const change of changes(api)) await expect(change()).rejects.toMatchObject(FIRST);

    expect((await api.personal.security({})).confirm).toEqual({
      done: false,
      ways: ['password', 'code'],
    });

    await byPassword(api);
    expect((await api.personal.security({})).confirm.done).toBe(true);
    await api.personal.signOutOthers({});

    await adminDb()
      .update(accountVerifications)
      .set({ expiresAt: sql`${accountVerifications.expiresAt} - interval '10 minutes'` })
      .where(like(accountVerifications.identifier, 'confirmed-%'));

    for (const change of changes(api)) await expect(change()).rejects.toMatchObject(FIRST);
  });

  it('counts for the browser that did it, no other one and nobody else', async () => {
    const here = await nara();
    const there = await signIn();
    const pat = await t.pat();

    await byPassword(here.api);
    await expect(there.api.personal.signOutOthers({})).rejects.toMatchObject(FIRST);
    await expect(pat.api.personal.signOutOthers({})).rejects.toMatchObject(FIRST);
  });

  it('ends with the session: a new sign-in there confirms again', async () => {
    const browser = await nara();
    const stolen = browser.cookie();

    await byPassword(browser.api);
    await browser.api.auth.signOut({});
    // What was copied from the browser before is worth nothing now.
    await expect(t.server.browser(stolen).api.personal.twoFactorSetup({})).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
    await browser.api.auth.signIn({ email: NARA.email, password: NARA.password });
    await expect(browser.api.personal.twoFactorSetup({})).rejects.toMatchObject(FIRST);
  });

  it('takes the code emailed to the person’s own address, once', async () => {
    const { api } = await nara();
    const confirm = (value: string) => api.personal.confirm({ way: 'code', value });

    await expect(confirm(emailedCode(NARA.email))).rejects.toMatchObject({ code: 'WRONG_CODE' });
    await api.personal.sendConfirmCode({});
    await expect(confirm(wrongCode(NARA.email))).rejects.toMatchObject({ code: 'WRONG_CODE' });
    await confirm(emailedCode(NARA.email));
    await expect(confirm(emailedCode(NARA.email))).rejects.toMatchObject({ code: 'WRONG_CODE' });
  });

  it('asks for the second step once that is on, never a mailbox or a password', async () => {
    const { api } = await nara();

    await confirmByCode(api, NARA.email);

    const { secret } = await api.personal.twoFactorSetup({});

    await api.personal.twoFactorEnable({ code: codeAt(secret, currentStep() - 1) });
    await expect(api.personal.twoFactorDisable({})).rejects.toMatchObject(FIRST);
    await api.personal.sendConfirmCode({});

    for (const input of [
      { way: 'code' as const, value: emailedCode(NARA.email) },
      { way: 'password' as const, value: NARA.password },
    ])
      await expect(api.personal.confirm(input)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });

    const code = codeAt(secret, currentStep());

    await api.personal.confirm({ way: 'app', value: code });
    // Seen over a shoulder, it works no second time.
    await expect(api.personal.confirm({ way: 'app', value: code })).rejects.toMatchObject({
      code: 'WRONG_CODE',
    });
    await api.personal.twoFactorDisable({});
  });

  it('stops guessing, however the tries are spread and whichever address they come from', async () => {
    const { api } = await nara();
    const cookies = [api, (await signIn()).api, (await signIn()).api];

    const tries = await Promise.all(
      Array.from({ length: 15 }, (_, index) =>
        byPassword(cookies[index % 3] ?? api, `Guess-pass-${index}`).then(
          () => 'right',
          (error: { code?: string }) => error.code ?? 'unknown',
        ),
      ),
    );

    expect(tries.filter((answer) => answer === 'WRONG_PASSWORD').length).toBeLessThanOrEqual(10);
    expect(tries).not.toContain('right');
    // Even the right one waits now, here and on the sign-in page.
    await expect(byPassword(api)).rejects.toMatchObject({ status: 429 });
  });

  it('counts wrong passwords together with those of the sign-in page', async () => {
    const { api } = await nara();

    await repeat(5, () =>
      expect(byPassword(api, 'Not-this-1')).rejects.toMatchObject({ code: 'WRONG_PASSWORD' }),
    );
    await repeat(5, () =>
      expect(
        t.server.browser().api.auth.signIn({ email: NARA.email, password: 'Not-this-1' }),
      ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' }),
    );
    await expect(byPassword(api)).rejects.toMatchObject({ code: 'TOO_MANY_ATTEMPTS' });
  });

  it('is nothing another site can do, or a member of one workspace for the whole account', async () => {
    const browser = await nara();

    for (const path of ['confirm', 'password', '2fa/setup', '2fa/disable', 'sign-out-others']) {
      const response = await fetch(t.server.url(`/core/v1/personal/${path}`), {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'sec-fetch-site': 'same-site',
          cookie: browser.cookie(),
        },
        body: '{}',
      });

      expect(response.status).toBe(403);
      expect(await response.text()).toContain('CROSS_SITE');
    }

    const member = await t.patAtAcme();

    await expect(member.api.personal.security({})).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('keeps when the password was changed, through a sign-in that stores it anew', async () => {
    const { api } = await nara();
    const { password } = await api.personal.security({});

    expect(password).toMatchObject({ set: true });
    expect(Date.now() - new Date(password.changedAt ?? 0).getTime()).toBeLessThan(60_000);

    const [before] = await adminDb().select().from(accountSessions);

    expect(before).toBeDefined();
    await signIn();
    expect((await api.personal.security({})).password).toEqual(password);
  });
});

/** Where a server has one workspace, or an organisation's own app signs its member in. */
describe('confirming it is me, as a member', () => {
  useTestDatabase();

  const t = useWorkspaces();

  it('comes before every change to how they sign in, on their browser alone', async () => {
    const here = await t.patAtAcme();
    const there = await t.patAtAcme();

    for (const change of [
      () => here.api.auth.changePassword({ newPassword: 'Taken-over-1' }),
      () => here.api.auth.twoFactorSetup({}),
      () => here.api.auth.twoFactorEnable({ code: '123456' }),
      () => here.api.auth.twoFactorDisable({}),
      () => here.api.auth.twoFactorRecoveryCodes({}),
      () => here.api.auth.signOutOthers({}),
    ])
      await expect(change()).rejects.toMatchObject(FIRST);

    await here.api.auth.confirm({ way: 'password', value: PAT_ACME.password });
    await expect(there.api.auth.signOutOthers({})).rejects.toMatchObject(FIRST);
    expect((await here.api.auth.security({})).confirm).toEqual({ done: true, ways: ['password'] });

    // It ends when they sign out, though somebody kept a copy of the cookie.
    const copy = t.server.browser(here.cookie());

    await here.api.auth.signOut({});
    await expect(copy.api.auth.signOutOthers({})).rejects.toMatchObject(FIRST);
  });

  it('stops guessing after ten tries, with every one in the audit log', async () => {
    const { api } = await t.patAtGlobex();
    const guess = () => api.auth.confirm({ way: 'password', value: 'Not-this-1' });

    await repeat(10, () => expect(guess()).rejects.toMatchObject({ code: 'WRONG_PASSWORD' }));
    await expect(guess()).rejects.toMatchObject({ status: 429 });
    expect(
      (await api.auth.activity({})).filter(({ action }) => action === 'account.sign_in_failed'),
    ).toHaveLength(10);
  });
});

describe('what the database keeps of a confirmation', () => {
  useTestDatabase();

  const t = useWorkspaces();

  it('names the session only by a hash', async () => {
    const pat = await t.pat();

    await confirmByCode(pat.api, PAT_ACME.email);

    const [session] = await adminDb().select().from(accountSessions);

    const [row] = await adminDb()
      .select()
      .from(accountVerifications)
      .where(eq(accountVerifications.identifier, `confirmed-${sha256(session?.id ?? '')}`));

    expect(row).toBeDefined();
    expect(JSON.stringify(row)).not.toContain(session?.id ?? randomToken(8));
  });
});
