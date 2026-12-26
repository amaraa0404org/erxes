import { newId, oauthClients, oauthRefreshTokens, users } from '@erxes/core-db';
import { SECURITY_START } from '@erxes/core-contract/workspacePaths';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { randomToken } from '~/lib/crypto';
import { adminDb, useTestDatabase } from './db';
import { confirmByCode, emailedCode } from './people';
import type { CoreClient } from './support';
import { codeAt, currentStep } from '~/modules/auth/totp';
import { codeIn, lastOf, NARA, SITE, useSignInServer } from './signInServer';
import { PAT_ACME, useWorkspaces } from './workspaces.fixture';

/** Signs Pat in at erxes itself, as before it had a sign-in server. */
const signInBefore = async (erxesApi: CoreClient) => {
  await erxesApi.personal.start({ email: PAT_ACME.email });
  await erxesApi.personal.verify({
    email: PAT_ACME.email,
    code: emailedCode(PAT_ACME.email),
  });

  // The sign-in page would ask for a missing name on the way.
  if (!(await erxesApi.personal.get({})).fullName)
    await erxesApi.personal.introduce({ fullName: 'Pat' });
};

const setNaraPassword = (id: CoreClient) =>
  id.personal.changePassword({ newPassword: 'Nara-pass-1' });

/** A person's Password & security page, at the sign-in server's own address. */
describe('the security page of a sign-in server', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useWorkspaces();
  const signIn = useSignInServer(t.server);
  const { nara, authorizeUrl, trade } = signIn;
  const erxes = (path: string) => t.server.url(path);

  afterEach(() => {
    config.signInServer.url = signIn.url();
  });

  /** Where erxes sends the browser for the page, coming from its own page `back`. */
  const open = (back = '/contacts?view=1') =>
    erxes(`${SECURITY_START}?${new URLSearchParams({ back, lang: 'mn' }).toString()}`);

  /** Confirms at the sign-in server, with the code it emails. */
  const confirm = async (id: CoreClient, email = NARA.email) => {
    await id.personal.sendConfirmCode({});
    await id.personal.confirm({ way: 'code', value: await signIn.emailedCode(email) });
  };

  it('sets up the second step there, which keeps this browser and ends the others', async () => {
    const laptop = await nara();
    const phone = await nara();

    await confirm(laptop.id);

    const { secret } = await laptop.id.personal.twoFactorSetup({});

    const { recoveryCodes } = await laptop.id.personal.twoFactorEnable({
      code: codeAt(secret, currentStep()),
    });

    expect(recoveryCodes.length).toBeGreaterThan(0);
    expect(await laptop.erxes.personal.get({})).toMatchObject({ twoFactor: true });
    expect(await laptop.id.personal.sessions({})).toHaveLength(1);
    await expect(phone.erxes.personal.get({})).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(phone.id.personal.get({})).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

    // What was confirmed before was less than it asks now.
    expect((await laptop.id.personal.security({})).confirm).toEqual({
      done: false,
      ways: ['app', 'recovery'],
    });
  });

  it('opens from erxes for whoever is signed in there, and leads back', async () => {
    const { visit, open: ask } = await nara();
    const page = new URL(lastOf(await visit(open())));

    expect(page.origin + page.pathname).toBe(signIn.url('/security'));
    expect(page.searchParams.get('lang')).toBe('mn');

    const back = page.searchParams.get('back') ?? '';

    expect(back).toBe(erxes('/contacts?view=1'));
    expect((await ask(signIn.url(`/home?to=${encodeURIComponent(back)}`))).to).toBe(back);
  });

  it('opens without signing in again for somebody signed in from before the switch', async () => {
    config.signInServer.url = undefined;

    const browser = signIn.browser();

    await signInBefore(browser.erxes);
    config.signInServer.url = signIn.url();

    expect(new URL(lastOf(await browser.visit(open()))).pathname).toBe('/security');
    expect(await browser.id.personal.security({})).toMatchObject({ email: PAT_ACME.email });
    expect(await browser.id.personal.sessions({})).toHaveLength(1);
  });

  it('shows the account of the person in erxes, when somebody else is signed in there', async () => {
    const browser = await nara();

    config.signInServer.url = undefined;
    await signInBefore(browser.erxes);
    config.signInServer.url = signIn.url();

    await browser.visit(open());
    expect(await browser.id.personal.get({})).toMatchObject({ email: PAT_ACME.email });
  });

  it('asks a stranger to sign in, and goes on to the page', async () => {
    const browser = signIn.browser();
    const way = await browser.visit(signIn.url('/enter?next=/security'));

    expect(new URL(lastOf(way)).pathname).toBe('/sign-in');
    await browser.prove(NARA.email, NARA.name);
    expect(lastOf(await browser.goOn(way))).toBe(signIn.url('/security'));
  });

  it('leads to no site it does not know', async () => {
    const { open: ask } = await nara();

    for (const to of [
      'https://evil.example/',
      '//evil.example/',
      'javascript:alert(1)',
      `${erxes('')}.evil.example/`,
      `https://site.example@evil.example/`,
    ]) {
      const query = encodeURIComponent(to);

      expect((await ask(signIn.url(`/home?to=${query}`))).to).toBe(erxes('/'));
      expect(new URL((await ask(signIn.url(`/enter?next=${query}`))).to ?? '').origin).toBe(
        signIn.url(''),
      );
    }

    expect((await ask(signIn.url('/home?to=https://site.example/settings'))).to).toBe(
      'https://site.example/settings',
    );
  });

  it('changes a password, and a confirmation in erxes or another browser is none here', async () => {
    const laptop = await nara();
    const phone = signIn.browser();

    await phone.prove(NARA.email);
    await confirmByCode(laptop.erxes, NARA.email);

    await expect(setNaraPassword(laptop.id)).rejects.toMatchObject({ code: 'CONFIRM_FIRST' });
    await confirm(laptop.id);
    await expect(setNaraPassword(phone.id)).rejects.toMatchObject({ code: 'CONFIRM_FIRST' });
    await setNaraPassword(laptop.id);
    expect(await laptop.id.personal.security({})).toMatchObject({ password: { set: true } });
    expect(await laptop.erxes.personal.get({})).toMatchObject({ email: NARA.email });
    await expect(phone.id.personal.get({})).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('says what each browser is signed in to, and signs out one or all others', async () => {
    const laptop = await nara();
    const verifier = randomToken(32);

    await trade(codeIn(await laptop.visit(authorizeUrl(verifier))), verifier);

    const phone = signIn.browser();
    const tablet = signIn.browser();

    await phone.prove(NARA.email);
    await tablet.prove(NARA.email);
    expect(await laptop.id.personal.sessions({})).toMatchObject([
      { current: true, apps: ['erxes', SITE] },
      { current: false, apps: [] },
      { current: false, apps: [] },
    ]);

    await confirm(laptop.id);

    const phoneId = (await phone.id.personal.sessions({}))[0]?.id ?? '';

    await laptop.id.personal.endSession({ id: phoneId });
    await expect(phone.id.personal.get({})).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(await tablet.id.personal.get({})).toMatchObject({ email: NARA.email });

    await laptop.id.personal.signOutOthers({});
    await expect(tablet.id.personal.get({})).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(await laptop.id.personal.sessions({})).toHaveLength(1);
    expect(await laptop.erxes.personal.get({})).toMatchObject({ email: NARA.email });
  });

  it('lists the apps of the person’s workspaces, and ends one of them', async () => {
    const pat = signIn.browser();
    const way = await pat.visit(signIn.start('/'));

    await pat.prove(PAT_ACME.email, 'Pat');
    await pat.goOn(way);

    const clientId = newId();
    const familyId = newId();

    const [member] = await adminDb().select().from(users).where(eq(users.id, t.ids.patAcme));

    await adminDb()
      .insert(oauthClients)
      .values({ id: clientId, name: 'Claude', redirectUris: ['http://127.0.0.1:4321/callback'] });
    await adminDb()
      .insert(oauthRefreshTokens)
      .values({
        id: newId(),
        orgId: t.ids.acme,
        clientId,
        userId: t.ids.patAcme,
        familyId,
        tokenHash: randomToken(16),
        scope: 'mcp',
        sessionVersion: member?.sessionVersion ?? 0,
        expiresAt: new Date(Date.now() + 86_400_000),
      });

    expect(await pat.id.personal.authorizedApps({})).toMatchObject([
      { familyId, name: 'Claude', workspace: 'Acme' },
    ]);

    const { id: stranger } = await nara();

    expect(await stranger.personal.authorizedApps({})).toEqual([]);
    await expect(stranger.personal.revokeApp({ familyId })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    await pat.id.personal.revokeApp({ familyId });
    expect(await pat.id.personal.authorizedApps({})).toEqual([]);
    await adminDb().delete(oauthClients).where(eq(oauthClients.id, clientId));
  });
});
