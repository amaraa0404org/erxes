import { entitlements } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { adminDb, useTestDatabase } from './db';
import { HR_SECRET } from './plugin';
import { pluginApi } from './pluginApi';
import { useTwoOrgs } from './support';
import { useWorkers } from './workers';

/** Plugins with core on Cloudflare's own runtime (workerd). */
describe('plugins of core on Cloudflare Workers', { timeout: 150_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const { worker } = useWorkers(t);
  let api: Awaited<ReturnType<typeof pluginApi>>;

  beforeAll(async () => {
    api = await pluginApi(worker.url(''));
    await worker.client(await worker.pluginToken()).plugins.registerManifest({
      title: 'HR',
      version: '2',
      api: { url: api.url },
      scopes: ['customers:read'],
      jobs: [{ name: 'clock', cron: '* * * * *' }],
      publicPaths: ['/hook'],
    });
  });

  afterAll(() => api.close());

  it('get their jobs from the background core, and call back', async () => {
    const calledBack: number[] = [];

    api.answers.job = async () => {
      const token = await worker.pluginToken(HR_SECRET, t.ids.org);

      const answer = await fetch(worker.url('/core/v1/customers'), {
        headers: worker.headers(token),
      });

      calledBack.push(answer.status);
    };

    await vi.waitFor(
      () => {
        expect(api.jobs.map(({ orgId }) => orgId)).toContain(t.ids.org);
        expect(calledBack).toContain(200);
      },
      { timeout: 130_000, interval: 500 },
    );
  });

  it('answer no caller from outside while the workspace is closed', async () => {
    await adminDb().insert(entitlements).values({ orgId: t.ids.org, orgStatus: 'suspended' });

    const closed = await fetch(worker.url(`/core/v1/plugins/hr/public/${t.ids.org}/hook`));

    expect(closed.status).toBe(503);
    expect(closed.headers.get('retry-after')).toBe('3600');
    await adminDb().delete(entitlements).where(eq(entitlements.orgId, t.ids.org));
  });
});
