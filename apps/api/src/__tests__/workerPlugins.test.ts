import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { coreOfOrg } from '~/worker/route';
import { useTestDatabase } from './db';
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

    // The background core answers until the public one has started.
    expect(await pluginCall()).toMatch(/\/(?:public:\d+|background)$/);
    await vi.waitFor(async () => expect(await pluginCall()).toContain('/public:'), {
      timeout: 20_000,
      interval: 500,
    });
    expect(await isAwake()).toBe(false);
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
