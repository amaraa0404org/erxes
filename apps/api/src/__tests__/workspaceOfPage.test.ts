import { describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { useTestDatabase } from './db';
import { PAT_ACME, PAT_GLOBEX, useWorkspaces } from './workspaces.fixture';

/** `auth.me`: the member, or why not. */
const Me = z.union([
  z.object({ user: z.object({ id: z.string() }) }).transform(({ user }) => user.id),
  z.object({ code: z.string() }).transform(({ code }) => code),
]);

const PHOTO = { name: 'photo.png', contentType: 'image/png', size: 600 };

const pageOf = (orgId: string) => `/o/${orgId}/sales/deals?stage=won`;

/** What a plugin's screens and pictures ask without saying for which workspace. */
describe('a call that names no workspace', () => {
  useTestDatabase();

  const t = useWorkspaces();

  type Browser = ReturnType<typeof t.server.browser>;

  interface Asked {
    method?: string;
    body?: string;
    headers?: Record<string, string>;
  }

  /** Pat, signed in to each workspace with the password they have there. */
  const patTwice = async () => {
    const { email, password } = PAT_ACME;
    const browser = t.server.browser();

    await browser.api.auth.signIn({ email, password, organizationId: t.ids.acme });
    await browser.api.auth.signIn({ ...PAT_GLOBEX, organizationId: t.ids.globex });

    return browser;
  };

  /** Asks core from a page, as `fetch` and `<img>` do there. */
  const askFrom = (browser: Browser, page: string, path: string, asked: Asked = {}) =>
    fetch(t.server.url(`/core/v1/${path}`), {
      ...asked,
      headers: {
        cookie: browser.cookie(),
        origin: t.server.url(''),
        'content-type': 'application/json',
        referer: new URL(page, t.server.url('/')).href,
        ...asked.headers,
      },
    });

  const memberFrom = async (browser: Browser, page: string, asked?: Asked) => {
    const response = await askFrom(browser, page, 'auth/me', asked);

    return Me.parse(await response.json());
  };

  /** Who the pages of both ask as, and where a tag is that Globex's page made. */
  const workApart = async (browser: Browser, name: string) => {
    const made = await askFrom(browser, pageOf(t.ids.globex), 'tags', {
      method: 'POST',
      body: JSON.stringify({ type: 'customer', name }),
    });

    const has = async (orgId: string) =>
      (await browser.inOrg(orgId).tags.list({ type: 'customer' })).data.some(
        (tag) => tag.name === name,
      );

    return {
      members: [
        await memberFrom(browser, pageOf(t.ids.acme)),
        await memberFrom(browser, pageOf(t.ids.globex)),
      ],
      made: made.ok,
      inAcme: await has(t.ids.acme),
      inGlobex: await has(t.ids.globex),
    };
  };

  it('is for its page’s workspace, where the person has several', async () => {
    expect(await workApart(await t.patEverywhere(), 'by-the-person')).toEqual({
      members: [t.ids.patAcme, t.ids.patGlobex],
      made: true,
      inAcme: false,
      inGlobex: true,
    });
  });

  it('is for its page’s workspace, where the browser has a session in each', async () => {
    expect(await workApart(await patTwice(), 'by-the-member')).toEqual({
      members: [t.ids.patAcme, t.ids.patGlobex],
      made: true,
      inAcme: false,
      inGlobex: true,
    });
  });

  it('is refused from the page of a workspace they are not in, never answered with another', async () => {
    expect(await memberFrom(await t.patEverywhere(), pageOf(t.ids.initech))).toBe(
      'WORKSPACE_UNAVAILABLE',
    );
    expect(await memberFrom(await patTwice(), pageOf(t.ids.initech))).toBe('UNAUTHORIZED');
  });

  it('is for the workspace it names, whatever its page', async () => {
    const pat = await t.patEverywhere();
    const headers = { 'x-erxes-org': t.ids.acme };

    expect(await memberFrom(pat, pageOf(t.ids.globex), { headers })).toBe(t.ids.patAcme);
  });

  it('is the person’s own from a page of no workspace, and from another site’s', async () => {
    const pat = await t.patEverywhere();

    expect(await memberFrom(pat, '/profile')).toBe(t.ids.patAcme);
    expect(await memberFrom(pat, `https://elsewhere.test${pageOf(t.ids.globex)}`)).toBe(
      t.ids.patAcme,
    );
  });

  it('finds a file in whichever of their workspaces has it, from a link that says no page', async () => {
    const pat = await t.patEverywhere();
    const started = await pat.inOrg(t.ids.globex).files.createUpload(PHOTO);

    await fetch(t.server.url(started.upload.url), {
      method: 'PUT',
      headers: started.upload.headers,
      body: Buffer.alloc(PHOTO.size),
    });

    const { id } = await pat.inOrg(t.ids.globex).files.complete({ id: started.file.id });

    const open = async (browser: Browser, query = '') => {
      const { status, headers } = await fetch(
        t.server.url(`/core/v1/files/${id}/download${query}`),
        { headers: { cookie: browser.cookie() }, redirect: 'manual' },
      );

      return { status, to: headers.get('location') ?? '' };
    };

    const inGlobex = `?erxesOrg=${t.ids.globex}`;

    expect(await open(pat)).toEqual({
      status: 302,
      to: `/core/v1/files/${id}/download${inGlobex}`,
    });
    expect((await open(pat, inGlobex)).to).toContain('/files/signed/');
    expect((await open(pat, '?download=1')).to).toContain('?download=1&erxesOrg=');
    // Of another person, and in the workspace a link names, it isn't there.
    expect((await open(await t.patAtAcme())).status).toBe(404);
    expect((await open(pat, `?erxesOrg=${t.ids.acme}`)).status).toBe(404);
  });

  it('signs out of its page’s workspace alone, where the browser has a session in each', async () => {
    const pat = await patTwice();

    await askFrom(pat, pageOf(t.ids.globex), 'auth/sign-out', { method: 'POST', body: '{}' });

    expect(await memberFrom(pat, pageOf(t.ids.globex))).toBe('UNAUTHORIZED');
    expect(await memberFrom(pat, pageOf(t.ids.acme))).toBe(t.ids.patAcme);
  });
});
