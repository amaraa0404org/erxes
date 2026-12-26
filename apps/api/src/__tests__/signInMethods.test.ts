import { oidcSignIn } from '@erxes/extension';
import { accountSessions, users } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { useExtensions } from '~/extensions/extensions';
import { codeAt, currentStep } from '~/modules/auth/totp';
import { allWorkspaces } from '~/modules/organizations/workspaces.service';
import { adminDb, useTestDatabase } from './db';
import { fakeOidc, type FakePerson } from './fakeOidc';
import { confirmByCode, signUp, verifyEmail } from './people';
import { PAT_ACME, PAT_GLOBEX, useWorkspaces } from './workspaces.fixture';

const NARA = { sub: 'google-nara', email: 'nara@example.test', name: 'Nara Bat' };

/** Every session started a while ago: longer than a confirmation lasts. */
const ageSessions = () =>
  adminDb()
    .update(accountSessions)
    .set({ createdAt: sql`now() - interval '11 minutes'` });

/** `/sign-in?problem=…` and `/sign-in#challenge=…`, taken apart. */
const pageOf = (location: string) => {
  const url = new URL(location, 'http://erxes.test');

  return {
    path: url.pathname,
    query: Object.fromEntries(url.searchParams),
    fragment: Object.fromEntries(new URLSearchParams(url.hash.slice(1))),
  };
};

describe('signing in through another service', () => {
  useTestDatabase();

  const t = useWorkspaces();
  const google = fakeOidc('https://accounts.google.test');
  const { registration } = config.auth;

  const googleSignIn = oidcSignIn({ id: 'google', label: 'Google', ...google.options });

  beforeEach(() => {
    config.auth.registration = true;
    useExtensions([{ name: 'test', signIn: [googleSignIn] }]);
  });
  afterEach(() => {
    config.auth.registration = registration;
    useExtensions([]);
  });

  /** Goes to the service and back as a browser does, as `person` there. */
  const through = async (
    person: FakePerson,
    { query = '', cookie = '', tamper = (url: URL) => url } = {},
  ) => {
    const started = await fetch(t.server.url(`/core/v1/sign-in/google${query}`), {
      redirect: 'manual',
      headers: cookie ? { cookie } : {},
    });

    if (started.status !== 302) return { status: started.status, page: pageOf('/'), session: '' };

    const away = started.headers.get('location') ?? '';

    // Refused before leaving for Google: a page of ours.
    if (away.startsWith('/')) return { status: 302, page: pageOf(away), session: '' };

    const attempt = started.headers.getSetCookie()[0]?.split(';')[0] ?? '';
    const back = tamper(google.consent(away, person));

    const finished = await fetch(t.server.url(`${back.pathname}${back.search}`), {
      redirect: 'manual',
      headers: { cookie: [attempt, cookie].filter(Boolean).join('; ') },
    });

    const session = finished.headers
      .getSetCookie()
      .find((set) => set.startsWith('erxes_session='))
      ?.split(';')[0];

    return {
      status: finished.status,
      page: pageOf(finished.headers.get('location') ?? ''),
      session: session ?? '',
    };
  };

  it('is offered on the sign-in page, and signs up a newcomer under their name there', async () => {
    expect((await t.server.client().auth.setupStatus({})).signIn).toEqual({
      password: true,
      emailCode: true,
      methods: [{ id: 'google', kind: 'redirect', label: 'Google', icon: null, loginLabel: null }],
      byEmail: false,
      passkeys: 'localhost',
    });

    const { page, session } = await through(NARA, { query: '?next=/o/abc/contacts' });

    expect(page.path).toBe('/o/abc/contacts');
    expect(await t.server.browser(session).api.personal.get({})).toMatchObject({
      email: NARA.email,
      fullName: NARA.name,
      hasPassword: false,
    });
    expect((await t.server.browser(session).api.personal.security({})).methods).toEqual([
      { id: 'google', label: 'Google', email: NARA.email },
    ]);

    // The next time they are in at once, whatever email Google has for them now.
    const again = await through(
      { ...NARA, email: 'nara.new@example.test' },
      { query: '?next=/o/abc/contacts' },
    );

    expect(again.page.path).toBe('/o/abc/contacts');
    expect((await t.server.browser(again.session).api.personal.get({})).email).toBe(NARA.email);
  });

  it('opens the account and workspaces of the same proved email', async () => {
    const { session } = await through({ sub: 'google-pat', email: PAT_ACME.email });
    const pat = t.server.browser(session);

    expect((await pat.inOrg(t.ids.acme).auth.me({})).user.id).toBe(t.ids.patAcme);
    // Another Google account with that address is somebody else until Pat connects it.
    const other = await through({ sub: 'google-other', email: PAT_ACME.email });

    expect(other.session).toBe('');
    expect(other.page.query.problem).toContain('another Google account');
  });

  it('lets in the owner of a workspace made for them, under their own name', async () => {
    const { orgId } = await allWorkspaces.create({
      name: 'Gobi',
      owner: { email: 'saraa@example.test' },
    });

    const { session } = await through({
      sub: 'google-saraa',
      email: 'saraa@example.test',
      name: 'Saraa',
    });

    const { user } = await t.server.browser(session).inOrg(orgId).auth.me({});

    expect(user).toMatchObject({ fullName: 'Saraa', role: 'owner' });
  });

  it('trusts no email the service did not check', async () => {
    const { page, session } = await through({
      sub: 'google-liar',
      email: PAT_ACME.email,
      verified: false,
    });

    expect(session).toBe('');
    expect(page.query.problem).toContain("didn't confirm");
  });

  it('takes only the answer to the sign-in this browser started', async () => {
    const forged = await through(NARA, {
      tamper: (url) => {
        url.searchParams.set('state', 'forged');

        return url;
      },
    });

    expect(forged.session).toBe('');
    expect(forged.page.query.problem).toBeTruthy();

    // The answer of another browser's sign-in, with no attempt of our own.
    const lost = await fetch(t.server.url('/core/v1/sign-in/google/callback?code=x&state=y'), {
      redirect: 'manual',
    });

    expect(pageOf(lost.headers.get('location') ?? '').query.problem).toContain('too long');

    const refused = await through(NARA, {
      tamper: (url) => {
        url.searchParams.delete('code');
        url.searchParams.set('error', 'access_denied');

        return url;
      },
    });

    expect(refused.page.query.problem).toBeTruthy();
  });

  it('says so on the sign-in page when the service is down', async () => {
    const down = oidcSignIn({
      id: 'google',
      label: 'Google',
      ...google.options,
      fetch: async () => new Response('down', { status: 503 }),
    });

    useExtensions([{ name: 'test', signIn: [down] }]);

    const { status, headers } = await fetch(
      t.server.url('/core/v1/sign-in/google?next=/o/abc/contacts'),
      { redirect: 'manual' },
    );

    const { path, query } = pageOf(headers.get('location') ?? '');

    expect(status).toBe(302);
    expect(path).toBe('/sign-in');
    expect(query).toMatchObject({ next: '/o/abc/contacts' });
    expect(query.problem).toContain("Signing in with Google didn't work");
  });

  it('sends only the emails it claims to a method without a button', async () => {
    const asked: (string | null)[] = [];

    useExtensions([
      {
        name: 'test',
        signIn: [
          {
            ...googleSignIn,
            button: false,
            claims: (email) => email === PAT_ACME.email,
            start: async (request) => {
              asked.push(request.email);

              return googleSignIn.start(request);
            },
          },
        ],
      },
    ]);

    const api = t.server.client();

    expect((await api.auth.setupStatus({})).signIn).toMatchObject({ methods: [], byEmail: true });
    expect((await api.auth.signInAt({ email: PAT_ACME.email })).redirect).toContain(
      '/core/v1/sign-in/google?email=',
    );
    expect((await api.auth.signInAt({ email: NARA.email })).redirect).toBeNull();

    // Signed in already: the workspace that asks for it says who, so nobody types their email twice.
    const { session } = await through({ sub: 'google-pat', email: PAT_ACME.email });
    const again = await through({ sub: 'google-pat', email: PAT_ACME.email }, { cookie: session });

    expect(again.session).not.toBe('');
    expect(asked).toEqual([null, PAT_ACME.email]);
    // Theirs to disconnect, and nobody else's to connect.
    expect((await t.server.browser(session).api.personal.security({})).methods).toHaveLength(1);

    const nara = t.server.browser();

    await signUp(nara.api, { email: NARA.email, fullName: NARA.name });
    expect((await nara.api.personal.security({})).methods).toEqual([]);
  });

  it('goes on only to pages of this erxes', async () => {
    await signUp(t.server.browser().api, { email: NARA.email, fullName: NARA.name });

    const next = async (value: string) =>
      (await through(NARA, { query: `?next=${encodeURIComponent(value)}` })).page;

    expect(await next('https://evil.example/x')).toMatchObject({ path: '/' });
    expect(await next('//evil.example/x')).toMatchObject({ path: '/', query: {} });
    expect(await next('/\\evil.example')).toMatchObject({ path: '/' });
    expect(await next('/profile?tab=security')).toMatchObject({
      path: '/profile',
      query: { tab: 'security' },
    });
  });

  it('still asks for the second step of the account', async () => {
    const { api } = t.server.browser();

    await signUp(api, { email: NARA.email, fullName: NARA.name });

    await confirmByCode(api, NARA.email);

    const { secret } = await api.personal.twoFactorSetup({});
    const step = currentStep();

    await api.personal.twoFactorEnable({ code: codeAt(secret, step - 1) });

    const { page, session } = await through(NARA);
    const browser = t.server.browser();

    expect(session).toBe('');
    await browser.api.auth.signInTwoFactor({
      challenge: page.fragment.challenge ?? '',
      code: codeAt(secret, step),
    });
    expect((await browser.api.personal.get({})).email).toBe(NARA.email);
  });

  it('connects to and disconnects from the account that is signed in', async () => {
    const pat = await t.pat();
    const theirs = { sub: 'google-pat-home', email: 'pat.home@gmail.test', verified: false };
    const query = '?connect=1&next=/profile/security';

    // Nobody signed in, or another site sending the browser here.
    expect((await through(theirs, { query })).status).toBe(401);
    // Nor before this browser confirmed it is them.
    expect((await through(theirs, { query, cookie: pat.cookie() })).page).toMatchObject({
      path: '/profile/security',
      query: { problem: 'connect' },
    });
    await confirmByCode(pat.api, PAT_ACME.email);

    const connected = await through(theirs, { query, cookie: pat.cookie() });

    expect(connected.page).toMatchObject({
      path: '/profile/security',
      query: { connected: 'google' },
    });
    expect((await pat.api.personal.security({})).methods).toEqual([
      { id: 'google', label: 'Google', email: theirs.email },
    ]);
    // Connected, the id is enough: the email there needs no proof.
    expect((await through(theirs)).session).not.toBe('');

    const boss = t.server.browser();

    await verifyEmail(boss.api, 'boss@globex.mn');

    await confirmByCode(boss.api, 'boss@globex.mn');

    const taken = await through(theirs, { query, cookie: boss.cookie() });

    expect(taken.page.query.problem).toBe('taken');

    await pat.api.personal.disconnectMethod({ method: 'google' });
    await expect(pat.api.personal.disconnectMethod({ method: 'google' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect((await through(theirs)).session).toBe('');
  });

  it('keeps the only way in connected where the server sends no email', async () => {
    const { session } = await through({ sub: 'google-pat', email: PAT_ACME.email });
    const pat = t.server.browser(session);

    const { driver, smtpUrl } = config.email;

    Object.assign(config.email, { driver: 'smtp', smtpUrl: undefined });

    try {
      // Nothing to type there: having just signed in is what counts, and not for long.
      expect((await pat.api.personal.security({})).confirm).toEqual({ done: true, ways: [] });
      await expect(pat.api.personal.disconnectMethod({ method: 'google' })).rejects.toMatchObject({
        code: 'LAST_LOGIN',
      });
      await ageSessions();
      await expect(pat.api.personal.disconnectMethod({ method: 'google' })).rejects.toMatchObject({
        code: 'CONFIRM_FIRST',
      });
    } finally {
      Object.assign(config.email, { driver, smtpUrl });
    }
  });

  it('signs in the member with that email on a server with one organisation', async () => {
    Object.assign(config.auth, { multiOrg: false, defaultSubdomain: 'globex' });

    try {
      const { session } = await through({ sub: 'google-pat-globex', email: PAT_GLOBEX.email });

      expect((await t.server.browser(session).api.auth.me({})).user.id).toBe(t.ids.patGlobex);

      const stranger = await through(NARA);

      expect(stranger.session).toBe('');
      expect(stranger.page.query.problem).toContain('Ask your admin');

      const invitee = 'google-invitee@globex.mn';

      await t.server
        .client({ user: t.ids.globexOwner, org: t.ids.globex })
        .users.invite({ email: invitee });

      const joined = await through({ sub: 'google-invitee', email: invitee });

      expect((await t.server.browser(joined.session).api.auth.me({})).user).toMatchObject({
        email: invitee,
        status: 'active',
      });

      await adminDb().update(users).set({ status: 'disabled' }).where(eq(users.email, invitee));
      expect((await through({ sub: 'google-invitee', email: invitee })).session).toBe('');
    } finally {
      config.auth.multiOrg = true;
      delete config.auth.defaultSubdomain;
    }
  });
});
