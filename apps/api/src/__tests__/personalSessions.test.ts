import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { readCookies } from '~/http/readCookies';
import { verifyWorkspacesToken, WORKSPACES_COOKIE } from '~/http/workspacesCookie';
import { useTestDatabase } from './db';
import { confirmByCode, signUp } from './people';
import { eventsOf, PAT_ACME, useWorkspaces } from './workspaces.fixture';

const NARA = { email: 'nara@example.test', fullName: 'Nara Bat', password: 'Personal-pass-1' };

/** The workspaces the routing cookie names; undefined without one core signed. */
const workspacesIn = (cookies: Record<string, string | undefined>) =>
  verifyWorkspacesToken(cookies[WORKSPACES_COOKIE] ?? '', [config.auth.signingKey ?? '']);

describe('where a person is signed in', () => {
  useTestDatabase();

  const t = useWorkspaces();
  const registration = config.auth.registration;

  beforeEach(() => {
    config.auth.registration = true;
  });
  afterEach(() => {
    config.auth.registration = registration;
  });

  const signIn = async () => {
    const browser = t.server.browser();

    await browser.api.auth.signIn({ email: NARA.email, password: NARA.password });

    return browser;
  };

  it('lists their browsers, this one first, and signs out one of the others', async () => {
    const here = t.server.browser();

    await signUp(here.api, NARA);

    const phone = await signIn();
    const tablet = await signIn();
    const [first, ...others] = await here.api.personal.sessions({});

    expect(first).toMatchObject({ current: true, method: null });
    expect(others.map((one) => one.current)).toEqual([false, false]);
    expect(JSON.stringify([first, ...others])).not.toContain('token');

    const phoneId = (await phone.api.personal.sessions({}))[0]?.id ?? '';

    await expect(here.api.personal.endSession({ id: phoneId })).rejects.toMatchObject({
      code: 'CONFIRM_FIRST',
    });
    await here.api.personal.confirm({ way: 'password', value: NARA.password });
    await here.api.personal.endSession({ id: phoneId });
    await expect(phone.api.personal.get({})).rejects.toMatchObject({ status: 401 });
    expect((await tablet.api.personal.get({})).email).toBe(NARA.email);
    expect(await here.api.personal.sessions({})).toHaveLength(2);
    expect(await eventsOf('account.sessions_ended')).toHaveLength(1);

    // Ended already, and this browser signs out another way.
    await expect(here.api.personal.endSession({ id: phoneId })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(here.api.personal.endSession({ id: first?.id ?? '' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('never shows or ends the sessions of somebody else', async () => {
    const nara = t.server.browser();

    await signUp(nara.api, NARA);

    const pat = await t.pat();
    const id = (await nara.api.personal.sessions({}))[0]?.id ?? '';

    expect((await pat.api.personal.sessions({})).map((one) => one.id)).not.toContain(id);
    await confirmByCode(pat.api, PAT_ACME.email);
    await expect(pat.api.personal.endSession({ id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await nara.api.personal.get({})).email).toBe(NARA.email);
  });

  it('tells the browser which workspaces are theirs, until they sign out', async () => {
    const call = async (path: string, body: Record<string, string>, cookie = '') => {
      const response = await fetch(t.server.url(`/core/v1${path}`), {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: t.server.url(''), cookie },
        body: JSON.stringify(body),
      });

      const cookies = response.headers.getSetCookie().map((set) => set.split(';')[0] ?? '');

      return readCookies(cookies.join('; '));
    };

    await signUp(t.server.browser().api, NARA);

    const signedIn = await call('/auth/sign-in', NARA);

    expect((await workspacesIn(signedIn))?.orgs).toEqual([]);

    const cookie = Object.entries(signedIn)
      .map(([name, value]) => `${name}=${value}`)
      .join('; ');

    const made = await call('/personal/workspace', { name: 'Nara Goods' }, cookie);

    expect((await workspacesIn(made))?.orgs).toHaveLength(1);

    const signedOut = await call('/auth/sign-out', {}, cookie);

    expect(signedOut[WORKSPACES_COOKIE]).toBe('');
    expect(await workspacesIn(signedOut)).toBeUndefined();
  });
});
