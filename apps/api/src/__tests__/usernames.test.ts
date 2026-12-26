import { accountMembers, accounts, newId, users } from '@erxes/core-db';
import { eq, inArray } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { nameAccounts } from '~/modules/personal/usernameMigration';
import { adminDb, useTestDatabase } from './db';
import { signUp, verifyEmail } from './people';
import { useWorkspaces } from './workspaces.fixture';

const taken = { code: 'TAKEN', data: { field: 'username' } };

/** An account from before usernames, made on a day of January. */
const made = (day: number, fullName: string | null) => ({
  id: newId(),
  email: `before${day}@example.test`,
  fullName,
  createdAt: new Date(Date.UTC(2026, 0, day)),
});

describe('usernames', () => {
  useTestDatabase();
  const t = useWorkspaces();
  const registration = config.auth.registration;

  beforeEach(() => {
    config.auth.registration = true;
  });
  afterEach(() => {
    config.auth.registration = registration;
  });

  const person = async (email: string, fullName: string) => {
    const browser = t.server.browser();

    await signUp(browser.api, { email, fullName });

    return browser;
  };

  const usernameOf = async ({ api }: Awaited<ReturnType<typeof person>>) =>
    (await api.personal.get({})).username;

  it('names people from their full name, in Latin letters, each their own', async () => {
    const [first, second, cyrillic, address, short] = [
      await person('n1@example.test', 'Nara Bold'),
      await person('n2@example.test', 'nara  bold'),
      await person('n3@example.test', 'Бат-Эрдэнэ Өлзий'),
      await person('n4@example.test', 'n4@example.test'),
      await person('n5@example.test', 'Admin'),
    ];

    expect(await usernameOf(first)).toBe('nara.bold');
    expect(await usernameOf(second)).toBe('nara.bold2');
    expect(await usernameOf(cyrillic)).toBe('bat.erdene.ulzii');
    // Nothing of an address someone typed as their name.
    expect(await usernameOf(address)).toBe('user');
    expect(await usernameOf(short)).toBe('admin2');
  });

  it('suggests a free one, and takes the one a new person chooses', async () => {
    await person('n1@example.test', 'Nara Bold');

    const { api } = t.server.browser();

    await verifyEmail(api, 'n2@example.test');

    expect(await api.personal.suggestUsername({ fullName: 'Nara Bold' })).toEqual({
      username: 'nara.bold2',
    });
    expect(await api.personal.checkUsername({ username: 'Nara.Bold' })).toEqual({ free: false });
    expect(await api.personal.checkUsername({ username: 'support' })).toEqual({ free: false });
    expect(await api.personal.checkUsername({ username: 'naraa_9' })).toEqual({ free: true });

    // A taken one leaves the account as it was, so they can try another.
    const about = { fullName: 'Nara Bold', password: 'Personal-pass-1' };

    await expect(api.personal.introduce({ ...about, username: 'NARA.bold' })).rejects.toMatchObject(
      taken,
    );
    await expect(
      api.personal.introduce({ ...about, username: 'erxes_help' }),
    ).rejects.toMatchObject(taken);

    await api.personal.introduce({ ...about, username: 'Naraa_9' });

    expect(await api.personal.get({})).toMatchObject({ username: 'naraa_9', hasPassword: true });
  });

  it('is one of a kind whatever its case, and follows the person into every workspace', async () => {
    await person('n1@example.test', 'Nara Bold');

    const pat = await t.patEverywhere();

    await pat.api.personal.update({ username: 'Pat_D' });

    const inBoth = await Promise.all(
      [t.ids.acme, t.ids.globex].map(async (id) => (await pat.inOrg(id).auth.me({})).user.username),
    );

    expect(inBoth).toEqual(['pat_d', 'pat_d']);

    await expect(pat.api.personal.update({ username: 'nara.BOLD' })).rejects.toMatchObject(taken);
    await expect(pat.api.personal.update({ username: 'root' })).rejects.toMatchObject(taken);
    expect((await pat.inOrg(t.ids.acme).auth.me({})).user.username).toBe('pat_d');

    // Their own again is no change.
    expect(await pat.api.personal.checkUsername({ username: 'pat_d' })).toEqual({ free: true });
  });

  it('refuses spaces, other letters, stray dots and wrong lengths', async () => {
    const { api } = await person('n1@example.test', 'Nara Bold');

    for (const username of ['ab', 'a b c', 'нараа', '.nara', 'nara.', 'na..ra', 'a'.repeat(31)]) {
      await expect(api.personal.update({ username })).rejects.toMatchObject({
        code: 'INVALID_INPUT',
      });
    }
  });

  it('lets nobody else change a person’s username', async () => {
    const owner = await t.patEverywhere();

    const [member] = await adminDb()
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, t.ids.patAcme));

    await expect(
      owner.inOrg(t.ids.acme).users.update({ id: member?.id ?? '', username: 'someone' }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });

  it('names the people who were here before usernames, the oldest first', async () => {
    const later = made(9, 'Болд');
    const earlier = made(2, 'Bold');
    const unnamed = made(1, null);
    const people = [later, earlier, unnamed];

    await adminDb().insert(accounts).values(people);
    await adminDb().insert(accountMembers).values({
      accountId: earlier.id,
      orgId: t.ids.globex,
      userId: t.ids.patGlobex,
      sessionVersion: 1,
    });

    await adminDb().transaction((tx) => nameAccounts(tx));

    const rows = await adminDb()
      .select({ id: accounts.id, username: accounts.username })
      .from(accounts)
      .where(
        inArray(
          accounts.id,
          people.map(({ id }) => id),
        ),
      );

    const named = new Map(rows.map((row) => [row.id, row.username]));

    expect(named.get(earlier.id)).toBe('bold');
    expect(named.get(later.id)).toBe('bold2');
    // They choose one when they say who they are.
    expect(named.get(unnamed.id)).toBeNull();

    const [member] = await adminDb().select().from(users).where(eq(users.id, t.ids.patGlobex));

    expect(member?.username).toBe('bold');
  });
});
