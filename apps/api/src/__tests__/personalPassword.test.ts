import { accountCodes, accountLogins, accounts, newId } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { hashPassword } from '~/lib/crypto';
import { adminDb, useTestDatabase } from './db';
import { emailedCode, repeat, signUp, verifyEmail } from './people';
import { eventsOf, PAT_ACME, useWorkspaces } from './workspaces.fixture';

const NARA = { email: 'nara@example.test', fullName: 'Nara Bat', password: 'Personal-pass-1' };

/** An account someone made for an address nobody proved: moved from the old erxes, or planted. */
const unproven = async (email: string, password: string) => {
  const id = newId();

  await adminDb().insert(accounts).values({ id, fullName: 'Someone' });
  await adminDb()
    .insert(accountLogins)
    .values({ accountId: id, email, passwordHash: await hashPassword(password) });

  return id;
};

describe('a person’s password', () => {
  useTestDatabase();

  const t = useWorkspaces();
  const registration = config.auth.registration;

  beforeEach(() => {
    config.auth.registration = true;
  });
  afterEach(() => {
    config.auth.registration = registration;
  });

  it("opens an account with a member's password once their email is proved", async () => {
    const browser = t.server.browser();
    const { email, password } = PAT_ACME;
    const first = await browser.api.auth.signIn({ email, password });

    if (!('confirmEmail' in first)) throw new Error('expected the email to need proof');
    expect(browser.cookie()).toBe('');
    expect(await adminDb().select().from(accounts)).toEqual([]);
    await expect(
      browser.api.personal.verify({ email, code: emailedCode(email), proof: first.proof }),
    ).resolves.toEqual({ personal: true });
    expect((await browser.inOrg(t.ids.acme).auth.me({})).user.id).toBe(t.ids.patAcme);

    // The next time the password alone is enough, and it is the account's own.
    await expect(t.server.browser().api.auth.signIn({ email, password })).resolves.toEqual({
      personal: true,
    });
    await expect(
      t.server.browser().api.auth.signIn({ email, password: 'Not-this-1' }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });

  it('never keeps a password that someone else chose for the address', async () => {
    const planted = 'Planted-pass-1';
    const id = await unproven(NARA.email, planted);
    const owner = t.server.browser();

    // The planter knows the password but can't read the mailbox.
    await expect(
      t.server.browser().api.auth.signIn({ email: NARA.email, password: planted }),
    ).resolves.toMatchObject({ confirmEmail: true });
    // The owner signs in with a code only.
    await verifyEmail(owner.api, NARA.email);
    expect(await owner.api.personal.get({})).toMatchObject({ hasPassword: false });
    await expect(
      t.server.browser().api.auth.signIn({ email: NARA.email, password: planted }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(await adminDb().select().from(accounts).where(eq(accounts.id, id))).toHaveLength(1);
  });

  it('keeps the password of a moved account for the person who proves both', async () => {
    const password = 'Moved-pass-1';

    await unproven(NARA.email, password);

    const { api } = t.server.browser();
    const first = await api.auth.signIn({ email: NARA.email, password });

    if (!('confirmEmail' in first)) throw new Error('expected the email to need proof');
    // Someone else's proof is worth nothing here.
    await api.personal.verify({
      email: NARA.email,
      code: emailedCode(NARA.email),
      proof: first.proof,
    });
    await expect(
      t.server.browser().api.auth.signIn({ email: NARA.email, password }),
    ).resolves.toEqual({ personal: true });
  });

  it('replaces a forgotten password with a code, ending every other session', async () => {
    const old = t.server.browser();
    const browser = t.server.browser();
    const newPassword = 'Recovered-pass-2';

    await signUp(old.api, NARA);
    await adminDb().delete(accountCodes);
    await verifyEmail(browser.api, NARA.email, { newPassword });
    await expect(old.api.personal.get({})).rejects.toMatchObject({ status: 401 });
    expect((await browser.api.personal.get({})).email).toBe(NARA.email);
    await expect(
      t.server.browser().api.auth.signIn({ email: NARA.email, password: NARA.password }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    await expect(
      t.server.browser().api.auth.signIn({ email: NARA.email, password: newPassword }),
    ).resolves.toEqual({ personal: true });
    expect(await eventsOf('account.password_changed')).toHaveLength(1);
  });

  it('changes the password with the old one, keeping this browser signed in', async () => {
    const here = t.server.browser();
    const there = t.server.browser();

    const change = (currentPassword: string, newPassword: string) =>
      here.api.personal.password({ currentPassword, newPassword });

    await signUp(here.api, NARA);
    await there.api.auth.signIn({ email: NARA.email, password: NARA.password });
    await expect(change('Not-this-1', 'Second-pass-2')).rejects.toMatchObject({
      code: 'WRONG_PASSWORD',
    });
    await expect(change(NARA.password, NARA.password)).rejects.toMatchObject({
      code: 'SAME_PASSWORD',
    });
    await expect(change(NARA.password, 'weak')).rejects.toMatchObject({ status: 400 });
    await change(NARA.password, 'Second-pass-2');
    await expect(there.api.personal.get({})).rejects.toMatchObject({ status: 401 });
    expect((await here.api.personal.get({})).email).toBe(NARA.email);
  });

  it('stops guessing at a password, never at the emailed code', async () => {
    await signUp(t.server.browser().api, NARA);

    const guess = () =>
      t.server.browser().api.auth.signIn({ email: NARA.email, password: 'Not-this-1' });

    await repeat(10, () => expect(guess()).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' }));

    // Even the right one waits now.
    await expect(
      t.server.browser().api.auth.signIn({ email: NARA.email, password: NARA.password }),
    ).rejects.toMatchObject({ status: 429 });
    await adminDb().delete(accountCodes);
    await expect(verifyEmail(t.server.browser().api, NARA.email)).resolves.toEqual({
      personal: true,
    });
  });
});
