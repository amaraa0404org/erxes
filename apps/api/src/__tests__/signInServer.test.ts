import { accountSessions } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { randomToken } from '~/lib/crypto';
import { codeAt, currentStep } from '~/modules/auth/totp';
import { z } from 'zod';
import { adminDb, useTestDatabase } from './db';
import { emailedCode, emailedToken } from './people';
import { settle } from './settle';
import { codeIn, lastOf, NARA, useSignInServer } from './signInServer';
import { PAT_ACME, useWorkspaces } from './workspaces.fixture';

const SignedIn = z.looseObject({ session: z.string() });

/** People signing in at a server of its own, for erxes and another site. */
describe('a sign-in server of its own', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useWorkspaces();
  const signIn = useSignInServer(t.server);
  const { start, nara, authorizeUrl, trade } = signIn;
  const erxes = (path: string) => t.server.url(path);

  afterEach(() => {
    config.signInServer.url = signIn.url();
  });

  /** Emails an invitation to Acme, and answers its page's address. */
  const invite = async (email: string) => {
    const pat = await t.patAtAcme();

    await pat.api.users.invite({ email });
    await settle();

    return `/o/${t.ids.acme}/accept-invitation?token=${encodeURIComponent(emailedToken(email, 'accept-invitation'))}`;
  };

  it('signs someone up there and brings them back to exactly where they were going', async () => {
    const page = '/o/abc/contacts?view=%D0%B0&x=1';
    const { way, erxes: api, id } = await nara(page);

    expect(lastOf(way)).toBe(erxes(page));
    expect(await api.personal.get({})).toMatchObject({ email: NARA.email, fullName: NARA.name });
    expect(await id.personal.get({})).toMatchObject({ email: NARA.email });
    // One browser, on one line of the list.
    expect(await api.personal.sessions({})).toHaveLength(1);
  });

  it('knows members by the email a workspace has, and brings their workspace along', async () => {
    const browser = signIn.browser();
    const way = await browser.visit(start('/'));

    await browser.prove(PAT_ACME.email, 'Pat');
    await browser.goOn(way);

    expect((await browser.erxes.personal.get({})).organizations).toMatchObject([{ name: 'Acme' }]);
  });

  it('signs in without asking again, and out of everything at once', async () => {
    const { visit, erxes: api, id } = await nara();

    await api.auth.signOut({});
    await expect(id.personal.get({})).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

    const way = await visit(start('/'));

    expect(new URL(lastOf(way)).pathname).toBe('/sign-in');
  });

  it('keeps a person signed in who was before the setting, there and at another site', async () => {
    config.signInServer.url = undefined;

    const browser = signIn.browser();

    await browser.erxes.personal.start({ email: PAT_ACME.email });

    await browser.erxes.personal.verify({
      email: PAT_ACME.email,
      code: emailedCode(PAT_ACME.email),
    });
    config.signInServer.url = signIn.url();

    expect(await browser.erxes.personal.get({})).toMatchObject({ email: PAT_ACME.email });

    const verifier = randomToken(32);
    const way = await browser.visit(authorizeUrl(verifier));

    expect(lastOf(way)).toMatch(/^https:\/\/site\.example\/auth\/done\?/);
    await expect((await trade(codeIn(way), verifier)).json()).resolves.toMatchObject({
      person: { email: PAT_ACME.email },
    });
    // Still one browser.
    expect(await browser.erxes.personal.sessions({})).toHaveLength(1);
  });

  it('goes back to erxes’s own sign-in page when the setting is taken away', async () => {
    const { way, erxes: api } = await nara();

    expect(lastOf(way)).toBe(erxes('/'));
    config.signInServer.url = undefined;
    expect(await api.personal.get({})).toMatchObject({ email: NARA.email });
    expect((await api.auth.setupStatus({})).signInPage).toBeNull();
    expect(lastOf(await signIn.browser().visit(start('/o/abc/')))).toBe(
      erxes('/sign-in?next=%2Fo%2Fabc%2F'),
    );
  });

  describe('invitations', () => {
    it('shows who invited them, joins on their click and opens the workspace', async () => {
      const browser = signIn.browser();
      const way = await browser.visit(start(await invite('nara1@example.test')));
      const next = new URL(lastOf(way)).searchParams.get('next') ?? '';
      const hint = new URL(next, signIn.url()).searchParams.get('hint') ?? '';

      expect(await browser.id.auth.signInRequest({ hint })).toMatchObject({
        invitation: { organization: 'Acme', email: 'nara1@example.test' },
      });
      await browser.prove('nara1@example.test', NARA.name);

      // Signed in, they are still asked: nobody joins by signing in alone.
      expect(new URL(lastOf(await browser.goOn(way))).pathname).toBe('/sign-in');

      const joined = await browser.visit(signIn.url(`${next}&joined=1`));

      expect(lastOf(joined)).toBe(erxes(`/o/${t.ids.acme}/`));
      expect((await browser.erxes.personal.get({})).organizations).toMatchObject([
        { name: 'Acme' },
      ]);
    });

    it('joins nobody whose email it is not for', async () => {
      const page = await invite('nara2@example.test');
      const browser = signIn.browser();
      const way = await browser.visit(start(page));
      const next = new URL(lastOf(way)).searchParams.get('next') ?? '';

      await browser.prove('someone@example.test', 'Someone');

      expect(lastOf(await browser.visit(signIn.url(`${next}&joined=1`)))).toBe(erxes(page));
      expect((await browser.erxes.personal.get({})).organizations).toEqual([]);
    });
  });

  it('tells another site when the person signed out, and signs them out from there', async () => {
    const { visit, erxes: api } = await nara();
    const verifier = randomToken(32);

    const signedIn = async () => {
      const answer = SignedIn.parse(
        await (await trade(codeIn(await visit(authorizeUrl(verifier))), verifier)).json(),
      );

      expect(answer).toMatchObject({
        person: { email: NARA.email, fullName: NARA.name, username: 'nara.bat', picture: null },
      });

      return answer.session;
    };

    const session = await signedIn();

    expect((await signIn.site('session', { session })).status).toBe(200);
    expect(await api.personal.sessions({})).toHaveLength(1);

    await signIn.site('session/end', { session });
    expect((await signIn.site('session', { session })).status).toBe(401);
    await expect(api.personal.get({})).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('signs out every device, sites and all, and keeps this browser through a new password', async () => {
    const laptop = await nara();
    const phone = signIn.browser();
    const way = await phone.visit(start('/'));

    await phone.prove(NARA.email);
    await phone.goOn(way);
    expect(await laptop.erxes.personal.sessions({})).toHaveLength(2);

    await laptop.erxes.personal.start({ email: NARA.email });

    await laptop.erxes.personal.password({
      code: emailedCode(NARA.email),
      newPassword: 'Nara-pass-1',
    });
    await expect(phone.erxes.personal.get({})).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(phone.id.personal.get({})).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(await laptop.id.personal.get({})).toMatchObject({ email: NARA.email });

    await laptop.erxes.personal.endSessions({});
    await expect(laptop.id.personal.get({})).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(await adminDb().select().from(accountSessions)).toEqual([]);
  });

  it('keeps the browser one through setting up the second step, which the next sign-in owes', async () => {
    const { erxes: api, id } = await nara();

    await api.personal.start({ email: NARA.email });

    await api.personal.password({ code: emailedCode(NARA.email), newPassword: 'Nara-pass-1' });

    const { secret } = await api.personal.twoFactorSetup({ password: 'Nara-pass-1' });

    await api.personal.twoFactorEnable({ code: codeAt(secret, currentStep()) });
    expect(await id.personal.get({})).toMatchObject({ twoFactor: true });
    expect(await api.personal.sessions({})).toHaveLength(1);

    const other = signIn.browser();
    const answer = await other.id.auth.signIn({ email: NARA.email, password: 'Nara-pass-1' });

    expect(answer).toMatchObject({ twoFactorRequired: true });
    await expect(other.id.personal.get({})).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

    const challenge = 'challenge' in answer ? answer.challenge : '';

    await other.id.auth.signInTwoFactor({ challenge, code: codeAt(secret, currentStep() + 1) });
    expect(await other.id.personal.get({})).toMatchObject({ email: NARA.email });
  });

  it('keeps the session there alive while the person works in erxes', async () => {
    const { erxes: api } = await nara();

    await adminDb()
      .update(accountSessions)
      .set({ expiresAt: sql`now() + interval '1 hour'` });
    await api.personal.get({});

    const rows = await adminDb()
      .select()
      .from(accountSessions)
      .where(eq(accountSessions.app, 'id'));

    expect(rows[0]?.expiresAt.getTime()).toBeGreaterThan(Date.now() + 11 * 3_600_000);
  });
});
