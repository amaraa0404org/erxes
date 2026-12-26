import { accountVerifications } from '@erxes/core-db';
import { SIGN_IN_START } from '@erxes/core-contract/workspacePaths';
import { sql } from 'drizzle-orm';
import { generateKeyPair } from 'jose';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { randomToken } from '~/lib/crypto';
import { adminDb, useTestDatabase } from './db';
import { emailedCode } from './people';
import { codeIn, lastOf, NARA, SITE, SITE_CALLBACK, useSignInServer } from './signInServer';
import { useWorkspaces } from './workspaces.fixture';

/** What the sign-in server must refuse, whoever asks. */
describe('a sign-in server of its own, misused', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useWorkspaces();
  const signIn = useSignInServer(t.server);
  const { start, nara, authorizeUrl, trade } = signIn;
  const erxes = (path: string) => t.server.url(path);

  afterEach(() => {
    config.signInServer.url = signIn.url();
  });

  /** A password typed from a network address. */
  const attempt = (email: string, password: string, address: string) =>
    fetch(signIn.url('/core/v1/auth/sign-in'), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': address },
      body: JSON.stringify({ email, password }),
    });

  /** What twelve wrong passwords in a row answer. */
  const answers = async (email: string, network: number) => {
    const seen: { status: number; body: string }[] = [];

    for (let index = 0; index < 12; index++) {
      const answer = await attempt(email, 'Wrong-pass-1', `203.0.${network}.${index}`);

      seen.push({ status: answer.status, body: await answer.text() });
    }

    return seen;
  };

  describe('sign-ins somebody else made or changed', () => {
    it('sends nobody to another site', async () => {
      for (const [index, next] of [
        'https://evil.example/',
        '//evil.example/',
        '/\\evil.example/',
        '/..//evil.example/',
        '/%2e%2e//evil.example/',
        'javascript:alert(1)',
      ].entries()) {
        const { way } = await nara(next, `nara${index}@example.test`);

        expect(new URL(lastOf(way)).origin).toBe(new URL(erxes('')).origin);
        expect(new URL(lastOf(way)).pathname.startsWith('//')).toBe(false);
      }
    });

    it('refuses a request that is not one of a known site, complete and to its own page', async () => {
      const { visit } = await nara();
      const verifier = randomToken(32);

      for (const changed of [
        { client_id: 'nobody' },
        { client_id: '__proto__' },
        { client_id: 'erxes' },
        { redirect_uri: 'https://evil.example/auth/done' },
        { redirect_uri: `${SITE_CALLBACK}/../elsewhere` },
        { redirect_uri: `${SITE_CALLBACK}?more=1` },
        { state: undefined },
        { state: '' },
        { code_challenge: undefined },
        { code_challenge: 'short' },
        { code_challenge_method: 'plain' },
        { code_challenge_method: undefined },
        { response_type: 'token' },
      ]) {
        expect(await visit(authorizeUrl(verifier, changed))).toEqual([
          authorizeUrl(verifier, changed),
          signIn.url('/sign-in?problem=link'),
        ]);
      }
    });

    it('trades a code once, for its own site, page and verifier, within a minute', async () => {
      const { visit } = await nara();
      const verifier = randomToken(32);
      const fresh = async () => codeIn(await visit(authorizeUrl(verifier)));

      const used = await fresh();

      expect((await trade(used, verifier)).status).toBe(200);
      expect((await trade(used, verifier)).status).toBe(401);

      expect((await trade(await fresh(), randomToken(32))).status).toBe(401);
      expect(
        (await trade(await fresh(), verifier, { redirect_uri: erxes(`${SIGN_IN_START}/callback`) }))
          .status,
      ).toBe(401);

      // A wrong guess uses the code up.
      const guessed = await fresh();

      await trade(guessed, randomToken(32));
      expect((await trade(guessed, verifier)).status).toBe(401);

      const late = await fresh();

      await adminDb()
        .update(accountVerifications)
        .set({ expiresAt: sql`now() - interval '1 second'` });
      expect((await trade(late, verifier)).status).toBe(401);
    });

    it('trades nothing for a person who signed out meanwhile', async () => {
      const { visit, id } = await nara();
      const verifier = randomToken(32);
      const code = codeIn(await visit(authorizeUrl(verifier)));

      await id.auth.signOut({});
      expect((await trade(code, verifier)).status).toBe(401);
    });

    it('takes calls only from a known site with its own key, meant for this server', async () => {
      const { privateKey } = await generateKeyPair('ES256');

      for (const wrong of [
        { key: privateKey },
        { as: 'nobody' },
        { as: 'erxes' },
        { audience: 'https://elsewhere.example' },
      ]) {
        expect((await signIn.site('session', { session: 'x' }, wrong)).status).toBe(401);
      }

      const bare = await fetch(signIn.url('/apps/session'), {
        method: 'POST',
        body: new URLSearchParams({ client_id: SITE, session: 'x' }),
      });

      expect(bare.status).toBe(401);
    });

    it('never signs a browser in with a code or state from another one', async () => {
      const attacker = await nara();
      // The attacker keeps their own way back, unused.
      await attacker.erxes.auth.signOut({});

      const left = await attacker.visit(start('/'));

      await attacker.prove(NARA.email);

      const next = new URL(lastOf(left)).searchParams.get('next') ?? '';
      const { to } = await attacker.open(signIn.url(next));

      expect(to).toContain(`${SIGN_IN_START}/callback?`);

      const victim = signIn.browser();
      const way = await victim.visit(to ?? '');

      // They are asked to sign in as themselves.
      expect(new URL(lastOf(way)).pathname).toBe('/sign-in');
      await expect(victim.erxes.personal.get({})).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
      await expect(victim.id.personal.get({})).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

      // With a sign-in of their own under way, somebody else's code doesn't fit it.
      const own = new URL(way.find((url) => url.includes('/authorize?')) ?? '');
      const swapped = new URL(to ?? '');

      swapped.searchParams.set('state', own.searchParams.get('state') ?? '');
      await victim.visit(swapped.href);
      await expect(victim.erxes.personal.get({})).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    });

    it('stops with a page, not a circle, for a browser that keeps no cookies', async () => {
      const way = await signIn.browser().visit(`${start('/')}&again=1`);
      const { searchParams } = new URL(way.find((url) => url.includes('/authorize?')) ?? '');
      const callback = `${SIGN_IN_START}/callback?code=x&state=${searchParams.get('state')}`;
      const [, stop] = await signIn.browser().visit(erxes(callback));

      expect(new URL(stop ?? '').pathname).toBe('/sign-in');
      expect(new URL(stop ?? '').searchParams.get('problem')).toContain("didn't work");
    });

    it('takes the word of erxes only for the browser that asked', async () => {
      config.signInServer.url = undefined;

      const attacker = await t.pat();

      config.signInServer.url = signIn.url();

      const own = signIn.browser();
      const asked = await own.open(authorizeUrl(randomToken(32)));

      expect(asked.to).toContain('/core/v1/sign-in/bridge?');

      // The attacker answers with their own session, and hands the way back to a stranger.
      const answered = await fetch(asked.to ?? '', {
        redirect: 'manual',
        headers: { cookie: attacker.cookie() },
      });

      const back = answered.headers.get('location') ?? '';
      const stranger = signIn.browser();

      expect(back).toContain('code=');
      await stranger.visit(back);
      await expect(stranger.id.personal.get({})).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    });
  });

  describe('guessing', () => {
    it('allows an address as many tries as erxes does, counted together', async () => {
      const statuses = await Promise.all(
        Array.from({ length: 24 }, (_, index) =>
          index % 2
            ? attempt(`a${index}@example.test`, 'x', '203.0.113.9').then(({ status }) => status)
            : fetch(erxes('/core/v1/auth/sign-in'), {
                method: 'POST',
                headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9' },
                body: '{}',
              }).then(({ status }) => status),
        ),
      );

      expect(statuses.filter((status) => status === 429)).toHaveLength(4);
    });

    it('answers the same for an email with an account and one without, locked or not', async () => {
      const { erxes: api } = await nara();

      await api.personal.start({ email: NARA.email });

      await api.personal.password({ code: emailedCode(NARA.email), newPassword: 'Nara-pass-1' });

      const known = await answers(NARA.email, 114);

      expect(known.at(-1)?.status).not.toBe(known[0]?.status);
      expect(await answers('nobody@example.test', 115)).toEqual(known);
    });

    it('uses an emailed code up after five wrong ones', async () => {
      const { id } = signIn.browser();

      await id.personal.start({ email: NARA.email });

      const code = await signIn.emailedCode(NARA.email);
      const wrong = code === '111111' ? '222222' : '111111';

      for (let index = 0; index < 5; index++)
        await expect(id.personal.verify({ email: NARA.email, code: wrong })).rejects.toMatchObject({
          code: 'WRONG_CODE',
        });

      await expect(id.personal.verify({ email: NARA.email, code })).rejects.toMatchObject({
        code: 'WRONG_CODE',
      });
    });
  });

  it('starts a new session at every sign-in, whatever cookie the browser came with', async () => {
    const { jar, prove } = await nara();
    const before = jar(signIn.url()).get('erxes_id');

    await prove(NARA.email);
    expect(jar(signIn.url()).get('erxes_id')).not.toBe(before);
  });

  it('takes the session of one site at no other', async () => {
    const { jar } = await nara();
    const erxesSession = jar(erxes('')).get('erxes_session') ?? '';
    const idSession = jar(signIn.url()).get('erxes_id') ?? '';

    const swapped = await Promise.all([
      fetch(signIn.url('/core/v1/personal/me'), {
        headers: { cookie: `erxes_id=${erxesSession}` },
      }),
      fetch(erxes('/core/v1/personal/me'), { headers: { cookie: `erxes_session=${idSession}` } }),
    ]);

    expect(swapped.map(({ status }) => status)).toEqual([401, 401]);
  });

  it('is shown in no frame, kept by no cache, and changed by no other site', async () => {
    const { headers } = await fetch(signIn.url('/authorize'), { redirect: 'manual' });

    expect(headers.get('x-frame-options')).toBe('DENY');
    expect(headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(headers.get('cache-control')).toBe('no-store');
    expect(headers.get('referrer-policy')).toBe('no-referrer');

    for (const from of [{ origin: 'https://evil.example' }, { 'sec-fetch-site': 'same-site' }]) {
      const blocked = await fetch(signIn.url('/core/v1/personal/start'), {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...from },
        body: JSON.stringify({ email: NARA.email }),
      });

      expect(blocked.status).toBe(403);
    }
  });

  it('answers nothing of a workspace', async () => {
    const { jar } = await nara();
    const cookie = `erxes_id=${jar(signIn.url()).get('erxes_id')}`;

    const statuses = await Promise.all(
      ['/auth/me', '/contacts/customers', '/users', '/personal/activity'].map(
        async (path) =>
          (await fetch(signIn.url(`/core/v1${path}`), { headers: { cookie } })).status,
      ),
    );

    expect(statuses.filter((status) => ![401, 404].includes(status))).toEqual([]);
  });
});
