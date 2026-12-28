import { entitlements } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { coreOfOrg } from '~/worker/route';
import { adminDb, useTestDatabase } from './db';
import { HR_SECRET } from './plugin';
import { pluginApi } from './pluginApi';
import { useTwoOrgs } from './support';
import { useWorkers } from './workers';

/** What plugins do for a workspace nobody is in, on Cloudflare's own runtime (workerd). */
describe('plugins and a core that sleeps', { timeout: 150_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const { worker, isUp } = useWorkers(t);
  let api: Awaited<ReturnType<typeof pluginApi>>;

  const isAwake = () => isUp(coreOfOrg(t.ids.org));

  /** Which core answers the plugin's call for the workspace. */
  const pluginCall = async () => {
    const answer = await fetch(worker.url('/core/v1/customers'), {
      headers: worker.headers(await t.pluginToken(undefined, t.ids.org)),
    });

    expect(answer.ok).toBe(true);

    return answer.headers.get('x-test-core');
  };

  beforeAll(async () => {
    api = await pluginApi(t.url(''));
    await t.client(await t.pluginToken()).plugins.registerManifest({
      title: 'HR',
      version: '2',
      api: { url: api.url },
      scopes: ['customers:read'],
      jobs: [{ name: 'clock', cron: '* * * * *' }],
      publicPaths: ['/hook'],
    });
  });

  afterAll(() => api.close());

  it('get their jobs and make their calls without waking it', async () => {
    await vi.waitFor(
      () => {
        expect(api.jobs.map(({ orgId }) => orgId)).toContain(t.ids.org);
      },
      { timeout: 130_000, interval: 500 },
    );

    const token = await fetch(worker.url('/core/v1/plugins/token'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'client_credentials',
        client_id: 'hr',
        client_secret: HR_SECRET,
        org: t.ids.org,
      }),
    });

    // Not the background core, though it is up and the public one has yet to start.
    expect(token.ok).toBe(true);
    expect(token.headers.get('x-test-core')).toContain('/public:');
    expect(await pluginCall()).toContain('/public:');
    expect(await isAwake()).toBe(false);
  });

  it('leave it asleep while it is closed, and a caller from outside gets an answer', async () => {
    // Not `allWorkspaces.setStatus`: the workspace's own core would mail its owners.
    await adminDb().insert(entitlements).values({ orgId: t.ids.org, orgStatus: 'suspended' });

    const closed = await fetch(worker.url(`/core/v1/plugins/hr/public/${t.ids.org}/hook`));

    expect(closed.status).toBe(503);
    expect(closed.headers.get('retry-after')).toBe('3600');
    expect(closed.headers.get('x-test-core')).toContain('/public:');
    expect(await isAwake()).toBe(false);
    await adminDb().delete(entitlements).where(eq(entitlements.orgId, t.ids.org));
  });

  it('use it while somebody is there', async () => {
    const answer = await fetch(worker.url('/core/v1/auth/me'), {
      headers: {
        ...worker.headers(await t.token(t.ids.owner)),
        'sec-fetch-site': 'same-origin',
      },
    });

    expect(answer.ok).toBe(true);
    await vi.waitFor(async () => expect(await pluginCall()).toContain(coreOfOrg(t.ids.org)), {
      timeout: 60_000,
      interval: 1000,
    });
    expect(await isAwake()).toBe(true);
  });
});
