import { resolve } from 'node:path';
import { afterAll, beforeAll } from 'vite-plus/test';
import { createTestHarness, experimental_readRawConfig } from 'wrangler';
import { config } from '~/config';
import { testDatabaseUrl } from './db';
import { fakeModel } from './fakeModel';
import { TEST_RUNTIME_ROLE } from './globalSetup';
import { HR_SECRET } from './plugin';
import { clientsOf, type useTwoOrgs } from './support';

const api = resolve(import.meta.dirname, '../..');

interface TestDeploy {
  /**
   * `lags`: Cloudflare still starts cores on the code of the deploy before. `broken`: its cores
   * can't start; `half-broken`: only the background one can. `slow` and `silent`: they
   * say how far they are after a second, or not at all. `sleepy`: a workspace's core takes three
   * seconds more to start.
   */
  how?: 'lags' | 'broken' | 'half-broken' | 'slow' | 'silent' | 'sleepy';
  /** How many milliseconds ago it was. */
  ago?: number;
}

export const WORKER_MODEL_KEY = 'fake-kimi-key-for-tests-0022';

/** The settings core's Worker deploys with, on the test's entry and database. */
const coreWorker = (modelUrl: string, vars: Record<string, string>) => {
  const { vpc_services: _tunnel, ...raw } = experimental_readRawConfig({
    config: resolve(api, 'wrangler.jsonc'),
  }).rawConfig;

  return {
    ...raw,
    main: resolve(import.meta.dirname, 'worker.entry.ts'),
    vars: {
      ...raw.vars,
      DATA_URL: testDatabaseUrl(),
      DATA_ROLE: TEST_RUNTIME_ROLE,
      CORE_JWT_SECRET: config.auth.jwtSecret,
      CORE_SIGNING_KEY: config.auth.signingKey ?? '',
      CORE_PLUGIN_KEYS: `hr:${HR_SECRET}`,
      ASSISTANT_KIMI_URL: modelUrl,
      LOG_LEVEL: 'silent',
      // One installation's settings: at many workspaces the assistant is each person's own.
      CORE_MULTI_ORG: 'false',
      CORE_ACCOUNT_REGISTRATION: 'false',
      APP_URLS_RETIRED: '',
      ...vars,
    },
  };
};

/**
 * Core and the compute runner in Cloudflare's own runtime (workerd), on the file's database, with
 * `vars` over the settings core's Worker has here.
 */
export const useWorkerd = (vars: Record<string, string> = {}) => {
  const harness = createTestHarness();
  const started: { base: string; model?: Awaited<ReturnType<typeof fakeModel>> } = { base: '' };
  const worker = clientsOf(() => started.base);

  beforeAll(async () => {
    started.model = await fakeModel(WORKER_MODEL_KEY);
    await harness.update({
      root: api,
      workers: [
        { config: coreWorker(started.model.url, vars) },
        { configPath: resolve(api, 'wrangler.compute.jsonc') },
      ],
    });
    started.base = (await harness.listen()).url.origin;
    await harness.getWorker('erxes-core').scheduled({ cron: '* * * * *' });
  });

  afterAll(async () => {
    await harness.close();
    await started.model?.close();
  });

  return {
    worker,
    model: () => {
      if (!started.model) throw new Error('the model has not started');

      return started.model;
    },
    /** Ends an organisation's core as a crash does (`./worker.entry.ts`). */
    crash: (orgId: string) => fetch(`${started.base}/__crash?core=org:${orgId}`),
    /** The same for the core with this role, of the deploy that runs or an older one. */
    crashCore: (role: string, of?: string) =>
      fetch(`${started.base}/__crash?core=${role}${of ? `&of=${of}` : ''}`),
    /** Whether the core with this role has started: asking doesn't start it. */
    isUp: async (role: string): Promise<unknown> =>
      (await fetch(`${started.base}/__is-up?core=${role}`)).json(),
    /** From now on a core gets no alarms, as when Cloudflare started another copy. */
    replaceCore: (role: string) => fetch(`${started.base}/__replace?core=${role}`),
    /** Deploys anew, and answers when that was. */
    deploy: async ({ how, ago = 0 }: TestDeploy = {}) => {
      const at = new Date(Date.now() - ago).toISOString();

      await fetch(`${started.base}/__deploy?at=${at}&how=${how ?? ''}`);

      return at;
    },
    /** What the object that knows the deploys does from now on, when it is asked. */
    deploysCore: (how: 'answers' | 'fails' | 'hangs') =>
      fetch(`${started.base}/__deploys-core?how=${how}`),
    /** Cron's call, as each minute. */
    cron: () => harness.getWorker('erxes-core').scheduled({ cron: '* * * * *' }),
  };
};

/** `useWorkerd`, with clients for the owners of two organisations. */
export const useWorkers = (t: ReturnType<typeof useTwoOrgs>) => {
  const workers = useWorkerd();

  return {
    ...workers,
    owner: () => workers.worker.client({ user: t.ids.owner, org: t.ids.org }),
    other: () => workers.worker.client({ user: t.ids.otherOwner, org: t.ids.otherOrg }),
  };
};
