import { accountCodes, accounts, accountSessions, newId } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { randomToken } from '~/lib/crypto';
import { PICTURE } from '~/modules/personal/avatarAddress';
import { keep } from '~/modules/signInServer/onceRows';
import { adminDb, useTestDatabase } from './db';
import { codeIn, lastOf, NARA, SITE_CALLBACK, useSignInServer } from './signInServer';
import { softDevice } from './softDevice';
import { useWorkspaces } from './workspaces.fixture';

const Traded = z.object({
  person: z.object({
    id: z.string(),
    emailVerified: z.boolean(),
    picture: z.string().nullable(),
  }),
  session: z.string(),
  auth_time: z.int(),
});

const now = () => Math.floor(Date.now() / 1000);

/** The sign-in on every one of Nara's browsers was an hour ago. */
const anHourAgo = () =>
  adminDb()
    .update(accountSessions)
    .set({ createdAt: sql`now() - interval '1 hour'` });

/** How a call to the server was refused. */
const say = async (answer: Promise<Response>) => {
  const { status } = await answer;

  return [status, z.object({ code: z.string() }).parse(await (await answer).json()).code];
};

/** What another site may ask of who is there, and what it learns. */
describe('a site that wants proof of who is there', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useWorkspaces();
  const signIn = useSignInServer(t.server);
  const { nara, authorizeUrl, trade, site } = signIn;

  type Browser = Awaited<ReturnType<typeof nara>>;

  /** Goes there from the site, and answers where that ends. */
  const ask = async (
    { visit }: Pick<Browser, 'visit'>,
    wanted: Record<string, string | undefined>,
  ) => {
    const verifier = randomToken(32);
    const way = await visit(authorizeUrl(verifier, wanted));

    return {
      way,
      page: new URL(lastOf(way)).pathname,
      trade: async (end = way) => Traded.parse(await (await trade(codeIn(end), verifier)).json()),
    };
  };

  const confirm = async (browser: Pick<Browser, 'id'>) => {
    await browser.id.personal.sendConfirmCode({});
    await browser.id.personal.confirm({
      way: 'code',
      value: await signIn.emailedCode(NARA.email),
    });
  };

  it('says when they signed in, and later when they confirmed', async () => {
    const browser = await nara();

    await anHourAgo();

    const { auth_time: signedIn } = await (await ask(browser, {})).trade();

    expect(now() - signedIn).toBeGreaterThanOrEqual(3600);
    expect(now() - signedIn).toBeLessThan(3700);

    await confirm(browser);

    const { auth_time: confirmed } = await (await ask(browser, {})).trade();

    expect(now() - confirmed).toBeLessThan(60);
  });

  it.each([
    ['prompt=login', { prompt: 'login' }],
    ['an older sign-in than max_age', { max_age: '600' }],
    ['max_age=0', { max_age: '0' }],
  ])('asks somebody signed in to confirm, once, for %s', async (_, wanted) => {
    const browser = await nara();

    await anHourAgo();

    const { way, page, trade: finish } = await ask(browser, wanted);

    expect(page).toBe('/confirm');
    // Going on without confirming leads there again.
    expect(new URL(lastOf(await browser.goOn(way))).pathname).toBe('/confirm');

    await confirm(browser);

    const end = await browser.goOn(way);

    expect(lastOf(end)).toMatch(new RegExp(`^${SITE_CALLBACK}`));
    expect(now() - (await finish(end)).auth_time).toBeLessThan(60);
  });

  it.each([
    ['prompt=login', { prompt: 'login' }],
    ['max_age', { max_age: '3600' }],
  ])('takes only the code from an account moved here, for %s', async (_, wanted) => {
    const password = 'Old-pass-1';
    const before = await nara();

    await confirm(before);
    await before.id.personal.changePassword({ newPassword: password });
    await adminDb().update(accounts).set({ emailVerified: false });

    // The old password may be a stranger's, and they typed it just now.
    const browser = signIn.browser();

    await browser.id.auth.signIn({ email: NARA.email, password });
    expect((await (await ask(browser, {})).trade()).person).toMatchObject({ emailVerified: false });

    const { way, page, trade: finish } = await ask(browser, wanted);

    expect(page).toBe('/confirm');
    expect((await browser.id.personal.security({})).confirm).toEqual({
      done: false,
      ways: ['code'],
    });
    await expect(
      browser.id.personal.confirm({ way: 'password', value: password }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    expect(new URL(lastOf(await browser.goOn(way))).pathname).toBe('/confirm');

    await adminDb().delete(accountCodes);
    await confirm(browser);

    const { person, auth_time: at, session } = await finish(await browser.goOn(way));

    expect(person).toMatchObject({ emailVerified: true });
    expect(now() - at).toBeLessThan(60);
    expect(await (await site('session', { session })).json()).toMatchObject({ person });
  });

  it('takes a passkey for it', async () => {
    const browser = await nara();
    const device = softDevice(signIn.url());

    await confirm(browser);
    await browser.id.personal.addPasskey(device.make(await browser.id.personal.passkeySetup({})));
    await anHourAgo();

    const { way } = await ask(browser, { prompt: 'login' });

    await browser.id.personal.confirmWithPasskey(
      device.answer(await browser.id.personal.passkeyConfirmStart({})),
    );
    expect(lastOf(await browser.goOn(way))).toContain('code=');
    expect(await browser.erxes.personal.get({})).toMatchObject({ email: NARA.email });
  });

  it('counts a sign-in made for the request, and one within max_age', async () => {
    const stranger = signIn.browser();
    const verifier = randomToken(32);
    const way = await stranger.visit(authorizeUrl(verifier, { prompt: 'login', asked: '1' }));

    expect(new URL(lastOf(way)).pathname).toBe('/sign-in');
    await stranger.prove(NARA.email, NARA.name);
    expect(lastOf(await stranger.goOn(way))).toContain('code=');

    const browser = await nara();

    await anHourAgo();
    expect((await ask(browser, { max_age: '7200' })).page).toBe('/auth/done');
  });

  it('believes nobody else about when a request came', async () => {
    const browser = await nara();

    await anHourAgo();

    const { way } = await ask(browser, { prompt: 'login' });
    const next = new URL(new URL(lastOf(way)).searchParams.get('next') ?? '', signIn.url());
    const since = next.searchParams.get('since') ?? '';

    await confirm(browser);

    // One from another request, from before they confirmed; and one nobody signed.
    for (const lie of [since, `${since}x`, 'e30.e30.e30'])
      expect(
        (await ask(browser, { prompt: 'login', state: 'another-state', since: lie })).page,
      ).toBe('/confirm');
  });

  it('refuses a request it does not know how to answer', async () => {
    const browser = await nara();

    for (const wrong of [{ prompt: 'none' }, { max_age: '-1' }, { max_age: 'soon' }])
      expect((await ask(browser, wrong)).page).toBe('/sign-in');
  });

  it('tells a session that ended from a site it does not know', async () => {
    const browser = await nara();
    const { session } = await (await ask(browser, {})).trade();

    expect((await site('session', { session })).status).toBe(200);
    await browser.id.auth.signOut({});
    expect(await say(site('session', { session }))).toEqual([401, 'SESSION_ENDED']);
    expect(await say(site('session', { session }, { as: 'nobody' }))).toEqual([
      401,
      'UNAUTHORIZED',
    ]);
  });
});

/** erxes asks for it again too, before a person does what can't be undone at once. */
describe('proving at erxes that it is still them', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useWorkspaces();
  const signIn = useSignInServer(t.server);
  const page = '/settings?delete=lake';
  const trip = () => `${signIn.start(page)}&fresh=1`;

  type Browser = Awaited<ReturnType<typeof signIn.nara>>;

  const confirmedAt = async ({ erxes }: Browser) =>
    (await erxes.personal.security({})).confirm.done;

  const proveThere = async ({ id }: Browser) => {
    await id.personal.sendConfirmCode({});
    await id.personal.confirm({ way: 'code', value: await signIn.emailedCode(NARA.email) });
  };

  it('goes there, and the same session comes back proven', async () => {
    const browser = await signIn.nara();

    await anHourAgo();
    expect(await confirmedAt(browser)).toBe(false);

    const before = new Map(browser.jar(t.server.url('')));
    const way = await browser.visit(trip());

    expect(new URL(lastOf(way)).pathname).toBe('/confirm');
    // Coming back without confirming proves nothing.
    expect(await confirmedAt(browser)).toBe(false);

    await proveThere(browser);
    expect(lastOf(await browser.goOn(way))).toBe(t.server.url(page));
    expect(await confirmedAt(browser)).toBe(true);
    expect(browser.jar(t.server.url(''))).toEqual(before);
  });

  it('takes only the code there, and here nothing, while nobody proved her email', async () => {
    const browser = await signIn.nara();

    await adminDb().update(accounts).set({ emailVerified: false });
    await adminDb()
      .update(accountSessions)
      .set({ confirmedAt: sql`now()` });
    expect(await confirmedAt(browser)).toBe(false);
    await expect(browser.erxes.personal.twoFactorSetup({})).rejects.toMatchObject({
      code: 'CONFIRM_FIRST',
    });

    const way = await browser.visit(trip());

    expect(new URL(lastOf(way)).pathname).toBe('/confirm');
    await adminDb().delete(accountCodes);
    await proveThere(browser);
    expect(lastOf(await browser.goOn(way))).toBe(t.server.url(page));
    expect(await confirmedAt(browser)).toBe(true);
  });

  it('proves nothing about her when somebody else comes back', async () => {
    const browser = await signIn.nara();

    await anHourAgo();

    const way = await browser.visit(trip());

    await browser.id.auth.signOut({});
    await browser.prove('bold@example.test', 'Bold Dorj');
    await browser.goOn(way);

    expect(await browser.erxes.personal.get({})).toMatchObject({ email: 'bold@example.test' });
  });
});

/** Whose picture an address is. */
const idIn = (address: string) => new URL(address).pathname.split('/').at(-1) ?? '';

const PNG = Buffer.from('iVBORw0KGgo=', 'base64');

/** A person's picture, for the sites that sign them in. */
describe('the picture a site shows', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useWorkspaces();
  const signIn = useSignInServer(t.server);

  /** Nara with a picture she gave erxes, and its address at the sign-in server. */
  const withPicture = async () => {
    const browser = await signIn.nara();

    const { token, upload } = await browser.erxes.personal.avatarUpload({
      contentType: 'image/png',
      size: PNG.length,
    });

    await fetch(t.server.url(upload.url), {
      method: upload.method,
      headers: upload.headers,
      body: PNG,
    });
    await browser.erxes.personal.avatarComplete({ token });

    const address = (await browser.id.personal.get({})).avatarUrl ?? '';

    return { browser, id: idIn(address), address };
  };

  it('comes from the sign-in server, for its own person and nobody else', async () => {
    const { browser, id, address } = await withPicture();
    const { response } = await browser.open(address);

    expect(address.split('?v=')[0]).toBe(signIn.url(`/picture/${id}`));
    expect(Buffer.from(await response.arrayBuffer())).toEqual(PNG);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('cache-control')).toBe('private, max-age=300');
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-site');

    const bold = await signIn.nara('/', 'bold@example.test');

    for (const other of [bold, signIn.browser()])
      expect((await other.open(address)).response.status).toBe(404);

    // Signed out, it is gone from this browser too.
    await browser.id.auth.signOut({});
    expect((await browser.open(address)).response.status).toBe(404);
  });

  it('opens at erxes with a word that names its person, and once', async () => {
    const { id } = await withPicture();

    const [other] = await adminDb()
      .insert(accounts)
      .values({ id: newId(), email: 'bold@example.test' })
      .returning();

    const at = (once: string) => fetch(t.server.url(`/core/v1/avatars/${id}?once=${once}`));
    const once = await keep(PICTURE, id, 60);

    expect((await at(once)).status).toBe(200);
    expect((await at(once)).status).toBe(401);
    expect((await at('guessed')).status).toBe(401);

    expect((await at(await keep(PICTURE, other?.id, 60))).status).toBe(401);
  });

  it('is never anything but a picture', async () => {
    const { browser, id, address } = await withPicture();

    await adminDb()
      .update(accounts)
      .set({ avatarContentType: 'text/html' })
      .where(eq(accounts.id, id));
    expect((await browser.open(address)).response.status).toBe(404);
  });

  it('stays where another service keeps it', async () => {
    const browser = await signIn.nara();
    const avatarUrl = 'https://pictures.example/nara.png';

    await adminDb().update(accounts).set({ avatarUrl }).where(eq(accounts.email, NARA.email));
    expect((await browser.id.personal.get({})).avatarUrl).toBe(avatarUrl);
  });
});
