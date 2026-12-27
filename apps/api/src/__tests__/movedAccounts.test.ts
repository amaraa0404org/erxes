import {
  accountIdentities,
  accountMembers,
  accountPasskeys,
  accounts,
  newId,
  PASSWORD_IDENTITY,
  users,
} from '@erxes/core-db';
import type { Extension } from '@erxes/extension';
import { eq } from 'drizzle-orm';
import { hashSync } from 'bcryptjs';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { useExtensions } from '~/extensions/extensions';
import { hashPassword, sha256 } from '~/lib/crypto';
import { codeAt, currentStep } from '~/modules/auth/totp';
import { adminDb, useTestDatabase } from './db';
import { confirmByCode, emailedCode, emailedToken, verifyEmail } from './people';
import { settle } from './settle';
import { PAT_ACME, useWorkspaces } from './workspaces.fixture';

const NOMIN = { email: 'nomin@example.test', password: 'Old-pass-1' };

const EVIL = { email: NOMIN.email, password: 'Evil-pass-1' };

const Seen = z.object({ email: z.string(), workspace: z.object({ memberEmail: z.string() }) });

/** Google, as far as it matters: it vouches for whoever types their address and "google". */
const vouching: Extension = {
  name: 'vouching',
  signIn: [
    {
      kind: 'password',
      id: 'google',
      label: 'Google',
      check: async ({ login, password }) => ({
        subject: `google-${login}`,
        email: login,
        emailVerified: password === 'google',
      }),
    },
  ],
  fetch: async (_, visitor) => Response.json(visitor),
  web: {
    manifestUrl: 'https://desk.test/mf-manifest.json',
    remote: 'desk_ui',
    pages: [
      {
        path: 'console',
        title: { en: 'Console', mn: 'Удирдлага' },
        module: './Console',
        visible: ({ email }) => email === NOMIN.email,
      },
    ],
  },
};

describe('an account moved here from another server', () => {
  useTestDatabase();

  const t = useWorkspaces();
  const made = { account: '', evil: '' };

  /** Nomin comes with Acme and her old password; Globex's admin gave her address one of theirs. */
  beforeEach(async () => {
    useExtensions([vouching]);
    Object.assign(made, { account: newId(), evil: newId() });

    await adminDb()
      .insert(accounts)
      .values({ id: made.account, email: NOMIN.email, fullName: 'Nomin' });
    await adminDb()
      .insert(accountIdentities)
      .values({
        id: newId(),
        accountId: made.account,
        method: PASSWORD_IDENTITY,
        subject: made.account,
        passwordHash: hashSync(sha256(NOMIN.password), 4),
      });

    const listed = { id: newId(), orgId: t.ids.acme };

    await adminDb()
      .insert(users)
      .values([
        { ...listed, email: NOMIN.email, role: 'member', status: 'active' },
        {
          id: made.evil,
          orgId: t.ids.globex,
          email: EVIL.email,
          passwordHash: await hashPassword(EVIL.password),
          role: 'owner',
          status: 'active',
        },
      ]);
    await adminDb().insert(accountMembers).values({
      orgId: listed.orgId,
      userId: listed.id,
      accountId: made.account,
      sessionVersion: 1,
    });
  });

  afterEach(async () => {
    useExtensions([]);
    await adminDb().delete(users).where(eq(users.email, NOMIN.email));
  });

  type Browser = ReturnType<typeof t.server.browser>;

  const cameIn = async () => {
    const browser = t.server.browser();

    expect(await browser.api.auth.signIn(NOMIN)).toEqual({ personal: true });

    return browser;
  };

  const workspacesOf = async ({ api }: Browser) =>
    (await api.personal.get({})).organizations.map(({ name }) => name);

  /** Sam, whose workspace nobody asked for, invites the address. */
  const inviteToInitech = async () => {
    const sam = t.server.browser();

    await verifyEmail(sam.api, 'sam@initech.mn');
    await sam.inOrg(t.ids.initech).users.invite({ email: NOMIN.email, role: 'member' });
    await settle();
  };

  const canSignIn = (credentials: typeof NOMIN) =>
    t.server
      .browser()
      .api.auth.signIn(credentials)
      .then(
        () => true,
        () => false,
      );

  it('opens with the old password what came with it, and nothing by its email', async () => {
    await inviteToInitech();

    const browser = await cameIn();

    expect(await workspacesOf(browser)).toEqual(['Acme']);
    expect(await browser.api.personal.get({})).toMatchObject({ locked: [], serverPages: [] });
    expect(await browser.api.personal.invitations({})).toEqual([]);
    expect((await browser.api.personal.inbox({})).invitations).toEqual([]);
    await expect(
      browser.api.personal.acceptInvitation({ organizationId: t.ids.initech }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    // The second time the password is kept as core keeps them now.
    expect(await workspacesOf(await cameIn())).toEqual(['Acme']);
  });

  it('takes an invitation by the link that was sent', async () => {
    await inviteToInitech();

    const browser = await cameIn();

    await browser.api.personal.join({ token: emailedToken(NOMIN.email, 'accept-invitation') });
    expect(await workspacesOf(browser)).toEqual(['Acme', 'Initech']);
  });

  it('gets the rest once the person who is signed in confirms with a code', async () => {
    await inviteToInitech();

    const browser = await cameIn();

    await confirmByCode(browser.api, NOMIN.email);
    expect(await workspacesOf(browser)).toEqual(['Acme', 'Globex']);
    expect(await browser.api.personal.invitations({})).toMatchObject([{ organization: 'Initech' }]);
    expect(await canSignIn(NOMIN)).toBe(true);
  });

  it('gets the rest once they add their own email', async () => {
    const browser = await cameIn();

    await adminDb().delete(users).where(eq(users.id, made.evil));
    await browser.api.personal.start({ email: NOMIN.email });
    expect(
      await browser.api.personal.claim({ email: NOMIN.email, code: emailedCode(NOMIN.email) }),
    ).toEqual({ added: [], locked: [] });
    expect((await browser.api.personal.get({})).serverPages).toHaveLength(1);
  });

  const ways: [string, (browser: Browser) => Promise<unknown>][] = [
    ['a code', ({ api }) => verifyEmail(api, NOMIN.email)],
    [
      'Google',
      ({ api }) =>
        api.auth.signInWithMethod({ method: 'google', login: NOMIN.email, password: 'google' }),
    ],
  ];

  it.each(ways)('is only the mailbox’s once %s proves it', async (_, prove) => {
    const thief = await cameIn();

    await adminDb().insert(accountPasskeys).values({
      id: newId(),
      accountId: made.account,
      name: 'Thief',
      publicKey: 'key',
      credentialId: 'thief',
      counter: 0,
      deviceType: 'singleDevice',
      backedUp: false,
      transports: 'internal',
    });

    const owner = t.server.browser();

    await prove(owner);
    expect(await workspacesOf(owner)).toEqual(['Acme', 'Globex']);
    await expect(thief.api.personal.get({})).rejects.toMatchObject({ status: 401 });
    expect(await canSignIn(NOMIN)).toBe(false);
    expect(await adminDb().select().from(accountPasskeys)).toEqual([]);
    // The next time nothing ends.
    await prove(t.server.browser());
    expect(await workspacesOf(owner)).toEqual(['Acme', 'Globex']);
  });

  it('can’t be locked by whoever knows only the old password', async () => {
    const thief = await cameIn();
    const { personal } = thief.api;

    expect((await personal.security({})).confirm).toEqual({ done: false, ways: ['code'] });
    await expect(
      personal.confirm({ way: 'password', value: NOMIN.password }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });

    for (const locking of [
      () => personal.twoFactorSetup({}),
      () => personal.passkeySetup({}),
      () => personal.changePassword({ newPassword: 'Thief-pass-1' }),
      () => personal.signOutOthers({}),
    ])
      await expect(locking()).rejects.toMatchObject({ code: 'CONFIRM_FIRST' });

    const owner = t.server.browser();

    expect(await verifyEmail(owner.api, NOMIN.email)).toEqual({ personal: true });
    expect(await workspacesOf(owner)).toEqual(['Acme', 'Globex']);
    expect((await owner.api.personal.security({})).twoFactor).toMatchObject({ on: false });
    await expect(personal.get({})).rejects.toMatchObject({ status: 401 });
  });

  it('gets a new password and an authenticator after one code', async () => {
    const { api } = await cameIn();
    const newPassword = 'New-pass-2';

    await confirmByCode(api, NOMIN.email);
    await api.personal.changePassword({ newPassword });

    const { secret } = await api.personal.twoFactorSetup({});
    const step = currentStep();

    await api.personal.twoFactorEnable({ code: codeAt(secret, step - 1) });
    expect((await api.personal.security({})).confirm.ways).toEqual(['app', 'recovery']);

    const again = t.server.browser();
    const first = await again.api.auth.signIn({ email: NOMIN.email, password: newPassword });

    if (!('challenge' in first)) throw new Error('Her app should be asked for');

    await again.api.auth.signInTwoFactor({
      challenge: first.challenge,
      code: codeAt(secret, step),
    });
    expect(await workspacesOf(again)).toEqual(['Acme', 'Globex']);
  });

  it('isn’t opened by a service that didn’t check the mailbox', async () => {
    await expect(
      t.server
        .browser()
        .api.auth.signInWithMethod({ method: 'google', login: NOMIN.email, password: 'typed' }),
    ).rejects.toMatchObject({ code: 'EMAIL_REQUIRED' });
  });

  it('isn’t opened by a password another workspace’s admin chose, which opens that one', async () => {
    const evil = t.server.browser();

    expect(await canSignIn(EVIL)).toBe(false);
    await evil.api.auth.signIn({ ...EVIL, organizationId: t.ids.globex });
    expect((await evil.inOrg(t.ids.globex).auth.me({})).user.id).toBe(made.evil);
    await expect(evil.inOrg(t.ids.acme).auth.me({})).rejects.toMatchObject({ status: 401 });
    await expect(evil.api.personal.get({})).rejects.toMatchObject({ status: 401 });

    // Nor is that member Nomin for the server's own pages.
    const answer = await fetch(t.server.url('/core/v1/x/vouching'), {
      headers: { origin: t.server.url(''), cookie: evil.cookie(), 'x-erxes-org': t.ids.globex },
    });

    expect(Seen.parse(await answer.json())).toEqual({
      email: '',
      workspace: { memberEmail: NOMIN.email },
    });
  });

  it('leaves the account of somebody who signed up here alone', async () => {
    const pat = await t.pat();
    const again = t.server.browser();

    await verifyEmail(again.api, PAT_ACME.email);
    expect(await workspacesOf(pat)).toEqual(['Acme']);
  });
});
