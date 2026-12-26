import {
  accountCodes,
  accountIdentities,
  accounts,
  newId,
  PASSWORD_IDENTITY,
} from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { hashPassword } from '~/lib/crypto';
import { adminDb, useTestDatabase } from './db';
import { repeat, signUp, verifyEmail } from './people';
import { eventsOf, PAT_ACME, useWorkspaces } from './workspaces.fixture';

const NARA = { email: 'nara@example.test', fullName: 'Nara Bat', password: 'Personal-pass-1' };

/** An account someone made for an address nobody proved: moved from the old erxes, or planted. */
const unproven = async (email: string, password: string) => {
  const id = newId();

  await adminDb().insert(accounts).values({ id, email, fullName: 'Someone' });
  await adminDb()
    .insert(accountIdentities)
    .values({
      id: newId(),
      accountId: id,
      method: PASSWORD_IDENTITY,
      subject: id,
      passwordHash: await hashPassword(password),
    });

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

  it("is the account's own: a member's password opens nothing before their email is proved", async () => {
    const { email, password } = PAT_ACME;
    const signIn = () => t.server.browser().api.auth.signIn({ email, password });
    const browser = t.server.browser();

    await expect(signIn()).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(await adminDb().select().from(accounts)).toEqual([]);

    await verifyEmail(browser.api, email);
    expect((await browser.inOrg(t.ids.acme).auth.me({})).user.id).toBe(t.ids.patAcme);
    await expect(signIn()).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });

  it('never keeps a password that someone else chose for the address', async () => {
    const planted = 'Planted-pass-1';
    const id = await unproven(NARA.email, planted);
    const owner = t.server.browser();

    // The planter knows the password but can't read the mailbox.
    await expect(
      t.server.browser().api.auth.signIn({ email: NARA.email, password: planted }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    // The owner signs in with a code only.
    await verifyEmail(owner.api, NARA.email);
    expect(await owner.api.personal.get({})).toMatchObject({ hasPassword: false });
    await expect(
      t.server.browser().api.auth.signIn({ email: NARA.email, password: planted }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(await adminDb().select().from(accounts).where(eq(accounts.id, id))).toHaveLength(1);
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

  it('changes the password once they confirm with the old one, keeping this browser signed in', async () => {
    const here = t.server.browser();
    const there = t.server.browser();

    const change = (newPassword: string) => here.api.personal.changePassword({ newPassword });

    const confirm = (value: string) => here.api.personal.confirm({ way: 'password', value });

    await signUp(here.api, NARA);
    await there.api.auth.signIn({ email: NARA.email, password: NARA.password });
    await expect(change('Second-pass-2')).rejects.toMatchObject({ code: 'CONFIRM_FIRST' });
    await expect(confirm('Not-this-1')).rejects.toMatchObject({ code: 'WRONG_PASSWORD' });
    await expect(change('Second-pass-2')).rejects.toMatchObject({ code: 'CONFIRM_FIRST' });
    await confirm(NARA.password);
    await expect(change(NARA.password)).rejects.toMatchObject({ code: 'SAME_PASSWORD' });
    await expect(change('weak')).rejects.toMatchObject({ status: 400 });
    await change('Second-pass-2');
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
