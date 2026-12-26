import type { StartAnswer } from '@erxes/core-contract';
import { decodeJwt } from 'jose';
import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { READ_CONTACTS } from './apiKeySupport';
import { forgetEntitlements } from '~/modules/plans/entitlements';
import { useTestDatabase } from './db';
import { planned, usePlanSource } from './planSource';
import { useWorkspaces } from './workspaces.fixture';

/** What a session says, without when it was made. */
const sessionOf = ({ pluginSession }: StartAnswer) => {
  if (!pluginSession) return null;

  const { iat, exp, jti, ...claims } = decodeJwt(pluginSession.token);

  return { apiUrl: pluginSession.apiUrl, claims };
};

describe('what a page starts with', () => {
  useTestDatabase();

  const t = useWorkspaces();
  const source = usePlanSource();

  type Browser = Awaited<ReturnType<typeof t.patEverywhere>>;

  let pat: Browser;

  beforeEach(async () => {
    pat = await t.patEverywhere();
    await pat.inOrg(t.ids.acme).plugins.install({ name: 'hr' });
  });

  it.each(['acme', 'globex'] as const)('is what each procedure answers: %s', async (name) => {
    const own = pat.inOrg(t.ids[name]);
    const { pluginSession, supportAccess, ...start } = await own.start.page({});

    expect(pluginSession).toBeUndefined();
    expect(start).toEqual({
      at: expect.any(Number) as unknown,
      me: await own.auth.me(),
      workspaces: await own.workspaces.list(),
      person: await pat.api.personal.get(),
      plugins: await own.plugins.list(),
      plan: await own.saas.plan(),
      license: await own.license.status(),
      slots: await own.extensions.slots(),
      favorites: await own.favorites.list(),
      views: await own.views.list({}),
    });

    // Pat owns Acme and is a plain member of Globex, who may not see this.
    expect(supportAccess).toEqual(name === 'acme' ? await own.supportAccess.settings() : undefined);
  });

  it('has a session for the plugin the page belongs to, where it is installed', async () => {
    const acme = pat.inOrg(t.ids.acme);
    const start = await acme.start.page({ page: 'hr' });
    const own = await acme.plugins.session({ name: 'hr' });

    expect(sessionOf(start)).toEqual(sessionOf({ pluginSession: own }));
    expect(sessionOf(start)?.claims).toMatchObject({ org: t.ids.acme, sub: t.ids.patAcme });

    await acme.plugins.uninstall({ name: 'hr' });

    for (const page of ['hr', 'contacts', 'Not a plugin!']) {
      const other = await acme.start.page({ page });

      expect(other.me).toBeDefined();
      expect(other.pluginSession).toBeUndefined();
    }
  });

  it('is only for the browser of somebody who works there', async () => {
    await expect(pat.inOrg(t.ids.initech).start.page({})).rejects.toMatchObject({
      status: 403,
      code: 'WORKSPACE_UNAVAILABLE',
    });
    await expect(t.server.browser().api.start.page({})).rejects.toMatchObject({ status: 401 });

    const { key } = await pat
      .inOrg(t.ids.acme)
      .apiKeys.create({ ...READ_CONTACTS, name: 'reads', lifetimeDays: 30 });

    await expect(t.server.client(key).start.page({})).rejects.toMatchObject({ status: 403 });
  });

  it('answers no other site', async () => {
    const statuses = await Promise.all(
      [
        { 'sec-fetch-site': 'cross-site' },
        { 'sec-fetch-site': 'same-site' },
        { origin: 'https://evil.test' },
        { 'sec-fetch-site': 'same-origin' },
      ].map(async (from) => {
        const response = await fetch(t.server.url('/core/v1/start'), {
          method: 'POST',
          headers: new Headers({
            cookie: pat.cookie(),
            'content-type': 'application/json',
            'x-erxes-org': t.ids.acme,
            ...from,
          }),
          body: JSON.stringify({ page: 'hr' }),
        });

        return response.status;
      }),
    );

    expect(statuses).toEqual([403, 403, 403, 200]);
  });

  it('answers one person 60 times a minute, whichever workspace they ask from', async () => {
    const asked = await Promise.allSettled(
      Array.from({ length: 62 }, (_, index) =>
        pat.inOrg(index % 2 ? t.ids.acme : t.ids.globex).start.page({}),
      ),
    );

    const refused = asked.filter(({ status }) => status === 'rejected');

    expect(refused).toHaveLength(2);
    expect(refused).toMatchObject([
      { reason: { status: 429, code: 'TOO_MANY_REQUESTS' } },
      { reason: { status: 429, code: 'TOO_MANY_REQUESTS' } },
    ]);
  });

  it('does not wait for a slow plan, and leaves out what it decides', async () => {
    const acme = pat.inOrg(t.ids.acme);

    source.start();
    source.sells(planned('hr'));
    source.takes(2000);
    forgetEntitlements(t.ids.acme);

    const asked = Date.now();
    const { plan, plugins, pluginSession, ...start } = await acme.start.page({ page: 'hr' });

    expect(Date.now() - asked).toBeLessThan(1500);
    expect([plan, plugins, pluginSession]).toEqual([undefined, undefined, undefined]);
    expect(start).toEqual({
      at: expect.any(Number) as unknown,
      me: await acme.auth.me(),
      workspaces: await acme.workspaces.list(),
      person: await pat.api.personal.get(),
      license: await acme.license.status(),
      slots: await acme.extensions.slots(),
      favorites: await acme.favorites.list(),
      views: await acme.views.list({}),
      supportAccess: await acme.supportAccess.settings(),
    });

    // Asked for by itself, the plan is waited for, and the next page starts with it.
    expect(await acme.saas.plan()).toMatchObject({ saas: true, plugins: [{ code: 'hr' }] });
    expect(await acme.start.page({ page: 'hr' })).toMatchObject({
      pluginSession: { token: expect.any(String) as unknown },
      plan: await acme.saas.plan(),
      plugins: await acme.plugins.list(),
    });
  });
});
