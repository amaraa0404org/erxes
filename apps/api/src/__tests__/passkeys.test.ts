import { accountSessions } from '@erxes/core-db';
import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { useExtensions } from '~/extensions/extensions';
import { codeAt, currentStep } from '~/modules/auth/totp';
import { loggedEmails } from '~/modules/email/email';
import { adminDb, useTestDatabase } from './db';
import { confirmByCode, repeat, signUp } from './people';
import { softDevice } from './softDevice';
import type { CoreClient } from './support';
import { eventsOf, useWorkspaces } from './workspaces.fixture';

const NARA = { email: 'nara@example.test', fullName: 'Nara Bat', password: 'Personal-pass-1' };
const BOLD = { email: 'bold@example.test', fullName: 'Bold Od', password: 'Personal-pass-2' };

const WRONG = { code: 'WRONG_PASSKEY' };
const OVER = { code: 'CHALLENGE_EXPIRED' };

const confirm = (api: CoreClient, { password } = NARA) =>
  api.personal.confirm({ way: 'password', value: password });

describe('passkeys', () => {
  useTestDatabase();

  const t = useWorkspaces();
  const { registration } = config.auth;

  beforeEach(() => {
    config.auth.registration = true;
  });
  afterEach(() => {
    config.auth.registration = registration;
    config.signInServer.url = undefined;
    useExtensions([]);
  });

  /** Someone signed in, who added the passkey of `device`. */
  const withPasskey = async (person = NARA) => {
    const { api, cookie } = t.server.browser();
    const device = softDevice(config.app.url);

    await signUp(api, person);
    await confirm(api, person);

    const passkey = await api.personal.addPasskey(device.make(await api.personal.passkeySetup({})));

    return { api, cookie, device, passkey };
  };

  type Device = ReturnType<typeof softDevice>;

  const signInWith = async (device: Device, lies: Parameters<Device['answer']>[1] = {}) => {
    const { api } = t.server.browser();

    await api.personal.signInWithPasskey(device.answer(await api.personal.passkeyStart({}), lies));

    return api;
  };

  it('signs in with one, in one step though the account has two', async () => {
    const { api, device, passkey } = await withPasskey();
    const { secret } = await api.personal.twoFactorSetup({});

    await api.personal.twoFactorEnable({ code: codeAt(secret, currentStep()) });
    expect(passkey).toMatchObject({ name: 'Laptop', lastUsedAt: null });

    const other = await signInWith(device);

    expect(await other.personal.get({})).toMatchObject({ email: NARA.email, twoFactor: true });

    const { passkeys, confirm: asked } = await other.personal.security({});

    expect(passkeys).toMatchObject([{ id: passkey.id, name: 'Laptop' }]);
    expect(passkeys[0]?.lastUsedAt).not.toBeNull();
    expect(asked).toEqual({ done: false, ways: ['passkey', 'app', 'recovery'] });
    expect((await eventsOf('account.signed_in')).at(-1)?.metadata).toMatchObject({
      method: 'passkey',
    });
  });

  it('adds and removes one only for somebody who confirmed, and tells their address', async () => {
    const { api } = t.server.browser();
    const device = softDevice(config.app.url);

    const news = () =>
      loggedEmails.filter(({ to, subject }) => to === NARA.email && subject.includes('passkey'));

    const told = news().length;

    await signUp(api, NARA);
    await expect(api.personal.passkeySetup({})).rejects.toMatchObject({ code: 'CONFIRM_FIRST' });
    await confirm(api);

    const made = device.make(await api.personal.passkeySetup({}), 'Nara <b>');
    const { id } = await api.personal.addPasskey(made);

    // The same answer adds nothing twice.
    await expect(api.personal.addPasskey(made)).rejects.toMatchObject(OVER);
    await api.personal.renamePasskey({ id, name: 'My phone' });
    expect((await api.personal.security({})).passkeys).toMatchObject([{ id, name: 'My phone' }]);

    // Signed in with the passkey itself: that isn't a confirmation yet.
    const other = await signInWith(device);

    await expect(other.personal.removePasskey({ id })).rejects.toMatchObject({
      code: 'CONFIRM_FIRST',
    });
    await expect(other.personal.addPasskey(made)).rejects.toMatchObject({ code: 'CONFIRM_FIRST' });
    await api.personal.removePasskey({ id });
    await expect(signInWith(device)).rejects.toMatchObject(WRONG);

    expect(news().slice(told)).toMatchObject([
      { subject: 'A passkey was added to your erxes account' },
      { subject: 'A passkey was removed from your erxes account' },
    ]);
    expect(news().at(told)?.html).toContain('Nara &lt;b&gt;');
    expect((await api.personal.activity({})).map(({ action }) => action)).toEqual(
      expect.arrayContaining(['account.passkey_added', 'account.passkey_removed']),
    );
  });

  it('confirms with one of the account’s own, on the browser that asked', async () => {
    const { device } = await withPasskey();
    const here = await signInWith(device);
    const there = await signInWith(device);
    const sessions = (await here.personal.sessions({})).length;
    const answer = device.answer(await here.personal.passkeyConfirmStart({}));

    await expect(there.personal.confirmWithPasskey(answer)).rejects.toMatchObject(OVER);
    await here.personal.confirmWithPasskey(answer);
    await expect(here.personal.confirmWithPasskey(answer)).rejects.toMatchObject(OVER);

    expect((await here.personal.security({})).confirm.done).toBe(true);
    expect((await there.personal.security({})).confirm.done).toBe(false);
    // The browser goes on with the session it had, and there is no other.
    expect(await here.personal.sessions({})).toHaveLength(sessions);
  });

  it('takes an answer once, and only to a question that was asked for the same thing', async () => {
    const { api, device } = await withPasskey();
    const stranger = t.server.browser().api;
    const answer = device.answer(await stranger.personal.passkeyStart({}));

    await expect(api.personal.confirmWithPasskey(answer)).rejects.toMatchObject(OVER);
    await stranger.personal.signInWithPasskey(answer);
    await expect(t.server.browser().api.personal.signInWithPasskey(answer)).rejects.toMatchObject(
      OVER,
    );

    // Asked to confirm, and brought to the sign-in page.
    await expect(
      stranger.personal.signInWithPasskey(
        device.answer(await api.personal.passkeyConfirmStart({})),
      ),
    ).rejects.toMatchObject(OVER);

    const asked = await stranger.personal.passkeyStart({});

    await expect(
      stranger.personal.signInWithPasskey({ ...device.answer(asked), challenge: 'made.up.token' }),
    ).rejects.toMatchObject(OVER);

    // An answer to the last question, sent with this one's token.
    await expect(
      stranger.personal.signInWithPasskey({ ...answer, challenge: asked.challenge }),
    ).rejects.toMatchObject(WRONG);
  });

  it.each([
    ['another page', { origin: 'https://evil.example' }],
    ['a page beside this one', { origin: 'http://localhost:3501' }],
    ['another host', { host: 'evil.example' }],
    ['a device that asked for no finger, face or PIN', { verified: false }],
  ])('refuses one signed for %s', async (_, lies) => {
    const { api, device } = await withPasskey();

    await expect(signInWith(device, lies)).rejects.toMatchObject(WRONG);
    await expect(
      api.personal.confirmWithPasskey(
        device.answer(await api.personal.passkeyConfirmStart({}), lies),
      ),
    ).rejects.toMatchObject(WRONG);
    await expect(
      api.personal.addPasskey(
        softDevice(config.app.url).make(await api.personal.passkeySetup({}), 'Other', lies),
      ),
    ).rejects.toMatchObject(WRONG);
    expect((await api.personal.security({})).passkeys).toHaveLength(1);
  });

  it('keeps one person’s from another', async () => {
    const nara = await withPasskey();
    const bold = await withPasskey(BOLD);
    const { id } = nara.passkey;

    // Bold's device, saying it is Nara's; and Nara's, held by whoever has Bold's browser.
    await expect(signInWith(bold.device, { id: nara.device.id })).rejects.toMatchObject(WRONG);
    await expect(
      bold.api.personal.confirmWithPasskey(
        nara.device.answer(await bold.api.personal.passkeyConfirmStart({})),
      ),
    ).rejects.toMatchObject(WRONG);

    await expect(bold.api.personal.removePasskey({ id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(bold.api.personal.renamePasskey({ id, name: 'Mine' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    // The very passkey Nara has, on Bold's account too.
    await expect(
      bold.api.personal.addPasskey(nara.device.make(await bold.api.personal.passkeySetup({}))),
    ).rejects.toMatchObject(WRONG);
    // What Bold was asked, answered on Nara's browser.
    await expect(
      nara.api.personal.addPasskey(
        softDevice(config.app.url).make(await bold.api.personal.passkeySetup({})),
      ),
    ).rejects.toMatchObject(OVER);

    expect((await nara.api.personal.security({})).passkeys).toMatchObject([nara.passkey]);
    expect((await bold.api.personal.security({})).passkeys).toHaveLength(1);
  });

  it('refuses a copy of a device, which counts behind it', async () => {
    const { device } = await withPasskey();
    const { api } = t.server.browser();
    const old = device.answer(await api.personal.passkeyStart({}));

    await signInWith(device);
    await expect(api.personal.signInWithPasskey(old)).rejects.toMatchObject(WRONG);
  });

  it('is never the only way in, or the only way to be rid of it', async () => {
    const { device, passkey } = await withPasskey();

    // The device is lost: their mailbox still signs them in and removes it.
    const { api } = t.server.browser();

    await api.auth.signIn({ email: NARA.email, password: NARA.password });
    await confirmByCode(api, NARA.email);
    await api.personal.removePasskey({ id: passkey.id });
    await expect(signInWith(device)).rejects.toMatchObject(WRONG);
    expect((await api.personal.security({})).confirm.ways).toEqual(['password', 'code']);
  });

  it('lets a fresh sign-in stand for the device with the only passkey', async () => {
    const { signIn } = config.auth;
    const { isProduction } = config;
    const { device, passkey } = await withPasskey();
    const api = await signInWith(device);
    const remove = () => api.personal.removePasskey({ id: passkey.id });

    // A server that emails nothing and takes no password.
    config.auth.signIn = { ...signIn, password: false };
    config.isProduction = true;

    try {
      expect((await api.personal.security({})).confirm).toEqual({ done: true, ways: ['passkey'] });
      await adminDb()
        .update(accountSessions)
        .set({ createdAt: sql`now() - interval '1 hour'` });
      await expect(remove()).rejects.toMatchObject({ code: 'CONFIRM_FIRST' });
      await api.personal.confirmWithPasskey(
        device.answer(await api.personal.passkeyConfirmStart({})),
      );
      await remove();
    } finally {
      config.auth.signIn = signIn;
      config.isProduction = isProduction;
    }
  });

  it('belongs to no email its company signs in', async () => {
    const { device } = await withPasskey();

    useExtensions([
      {
        name: 'company',
        signIn: [
          {
            kind: 'redirect',
            id: 'sso',
            label: 'Company',
            claims: (email) => email === NARA.email,
            start: async () => ({ url: 'https://sso.company.test/' }),
            finish: async () => ({ subject: '1', email: NARA.email, emailVerified: true }),
          },
        ],
      },
    ]);

    await expect(signInWith(device)).rejects.toMatchObject({ code: 'SIGN_IN_UNAVAILABLE' });
  });

  it('is offered at a host browsers take one for, and nowhere else', async () => {
    const api = t.server.client();
    const offered = async () => (await api.auth.setupStatus({})).signIn.passkeys;
    const { url } = config.app;

    expect(await offered()).toBe('localhost');

    config.signInServer.url = 'https://id.example.test';
    expect(await offered()).toBeNull();
    await expect(api.personal.passkeyStart({})).rejects.toMatchObject({
      code: 'SIGN_IN_UNAVAILABLE',
    });
    config.signInServer.url = undefined;

    for (const bare of ['http://127.0.0.1:3500', 'http://[::1]:3500']) {
      config.app.url = bare;
      expect(await offered()).toBeNull();
    }

    config.app.url = url;
    config.auth.multiOrg = false;
    expect(await offered()).toBeNull();
    config.auth.multiOrg = true;
  });

  it('counts tries to confirm, whichever passkey', async () => {
    const { api, device } = await withPasskey();
    const stale = device.answer(await api.personal.passkeyConfirmStart({}));

    await api.personal.confirmWithPasskey(stale);

    // The password that confirmed first and the passkey above were two.
    await repeat(8, () =>
      expect(api.personal.confirmWithPasskey(stale)).rejects.toMatchObject(OVER),
    );
    await expect(api.personal.confirmWithPasskey(stale)).rejects.toMatchObject({
      code: 'TOO_MANY_REQUESTS',
    });
  });
});
