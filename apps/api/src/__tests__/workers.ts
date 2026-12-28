import { resolve } from 'node:path';
import { afterAll, beforeAll } from 'vite-plus/test';
import { createTestHarness, experimental_readRawConfig } from 'wrangler';
import { config } from '~/config';
import { testDatabaseUrl } from './db';
import { fakeModel } from './fakeModel';
import { RUNTIME_PASSWORD, TEST_RUNTIME_ROLE } from './globalSetup';
import { HR_SECRET } from './plugin';
import { clientsOf, type useTwoOrgs } from './support';
import type { TestDeploys } from './workerDeployed';

const api = resolve(import.meta.dirname, '../..');

interface TestDeploy {
  /** Cloudflare still starts its background core on the code of the deploy before. */
  lags?: boolean;
  /** How many milliseconds ago it was. */
  ago?: number;
}

interface Settings {
  /** Over the settings core's Worker has here. */
  vars?: Record<string, string>;
  /** How many deploys the test makes, the first one too: each is a Worker of its own. */
  deploys?: number;
  /** Those of them whose background core can't start. */
  broken?: number[];
  /** Those of them whose settings core refuses: neither its requests nor its jobs can start. */
  refused?: number[];
  /** Over the settings the doorbell's Worker has here. */
  doorbellVars?: Record<string, string>;
  /** Without it requests reach Postgres as the background core does. */
  hasHyperdrive?: boolean;
}

export const WORKER_MODEL_KEY = 'fake-kimi-key-for-tests-0022';

/** The test's database as Hyperdrive logs in to it: as the runtime role itself. */
export const hyperdriveTo = (role: string, password: string) => {
  const database = new URL(testDatabaseUrl());

  database.username = role;
  database.password = password;

  return [{ binding: 'HYPERDRIVE', id: 'test', localConnectionString: database.href }];
};

const nameOf = (deploy: number) => (deploy ? `erxes-core-${deploy}` : 'erxes-core');

/** The settings core's Worker deploys with, on the test's entry and database. */
const coreWorker = (
  deploy: number,
  modelUrl: string,
  { vars, deploys = 1, broken = [], refused = [], hasHyperdrive = true }: Settings,
) => {
  const {
    vpc_services: _tunnel,
    hyperdrive: _production,
    ...raw
  } = experimental_readRawConfig({ config: resolve(api, 'wrangler.jsonc') }).rawConfig;

  const others = Array.from({ length: deploys }, (_, index) => ({
    name: `CORE_${index}`,
    class_name: 'Core',
    ...(index === deploy ? {} : { script_name: nameOf(index) }),
  }));

  return {
    ...raw,
    name: nameOf(deploy),
    main: resolve(import.meta.dirname, 'worker.entry.ts'),
    durable_objects: { bindings: [...(raw.durable_objects?.bindings ?? []), ...others] },
    ...(hasHyperdrive ? { hyperdrive: hyperdriveTo(TEST_RUNTIME_ROLE, RUNTIME_PASSWORD) } : {}),
    vars: {
      ...raw.vars,
      TEST_DEPLOY: String(deploy),
      TEST_BROKEN: String(broken.includes(deploy)),
      DATA_URL: testDatabaseUrl(),
      DATA_ROLE: TEST_RUNTIME_ROLE,
      CORE_JWT_SECRET: config.auth.jwtSecret,
      CORE_SIGNING_KEY: refused.includes(deploy) ? 'no key' : (config.auth.signingKey ?? ''),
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

/** The settings the doorbell's Worker deploys with, on the test's entry and database. */
const doorbellWorker = ({ deploys = 1, doorbellVars }: Settings) => {
  const { vpc_services: _tunnel, ...raw } = experimental_readRawConfig({
    config: resolve(api, 'wrangler.doorbell.jsonc'),
  }).rawConfig;

  return {
    ...raw,
    main: resolve(import.meta.dirname, 'doorbell.entry.ts'),
    // Core's Worker as the settings bind it, of each deploy.
    services: (raw.services ?? []).flatMap((service) =>
      Array.from({ length: deploys }, (_, index) => ({
        ...service,
        binding: `${service.binding}_${index}`,
        service: nameOf(index),
      })),
    ),
    vars: {
      ...raw.vars,
      DATA_URL: testDatabaseUrl(),
      DATA_ROLE: TEST_RUNTIME_ROLE,
      ...doorbellVars,
    },
  };
};

/** The settings the Worker of browsers' rooms deploys with, on the test's entry. */
const liveWorker = () => ({
  ...experimental_readRawConfig({ config: resolve(api, 'wrangler.live.jsonc') }).rawConfig,
  main: resolve(import.meta.dirname, 'live.entry.ts'),
});

/** Web's Worker, bound to core's of each deploy. */
const frontWorker = (deploys: number, compatibilityDate?: string) => ({
  name: 'front',
  main: resolve(import.meta.dirname, 'workerFront.entry.ts'),
  compatibility_date: compatibilityDate,
  vars: { TEST_DEPLOYS: String(deploys) },
  services: [
    ...Array.from({ length: deploys }, (_, index) => ({
      binding: `DEPLOY_${index}`,
      service: nameOf(index),
    })),
    { binding: 'DOORBELL', service: 'erxes-doorbell' },
    { binding: 'LIVE', service: 'erxes-live' },
  ],
});

/** Core, the doorbell, browsers' rooms and the compute runner in Cloudflare's own runtime (workerd), on the file's database. */
export const useWorkerd = (settings: Settings = {}) => {
  const { deploys = 1 } = settings;
  const harness = createTestHarness();
  const started: { base: string; model?: Awaited<ReturnType<typeof fakeModel>> } = { base: '' };
  const worker = clientsOf(() => started.base);

  // The first deploy settled an hour ago.
  let told: TestDeploys = {
    times: [new Date(Date.now() - 60 * 60_000).toISOString()],
    lags: null,
    deploysCore: 'answers',
  };

  const tell = async (next: Partial<TestDeploys>) => {
    told = { ...told, ...next };
    await fetch(`${started.base}/__deploys`, { method: 'POST', body: JSON.stringify(told) });
  };

  /** Cron's calls, as each minute: core's, and the doorbell's. */
  const cron = async () => {
    const names = [nameOf(told.times.length - 1), 'erxes-doorbell'];

    await Promise.all(
      names.map((name) => harness.getWorker(name).scheduled({ cron: '* * * * *' })),
    );
  };

  beforeAll(async () => {
    const model = await fakeModel(WORKER_MODEL_KEY);

    const cores = Array.from({ length: deploys }, (_, index) =>
      coreWorker(index, model.url, settings),
    );

    started.model = model;
    await harness.update({
      root: api,
      workers: [
        { config: frontWorker(deploys, cores[0]?.compatibility_date) },
        ...cores.map((core) => ({ config: core })),
        { config: doorbellWorker(settings) },
        { config: liveWorker() },
        { configPath: resolve(api, 'wrangler.compute.jsonc') },
      ],
    });
    started.base = (await harness.listen()).url.origin;
    await tell({});
    await cron();
  });

  afterAll(async () => {
    await harness.close();
    await started.model?.close();
  });

  const askDeploy = async (path: string, of = ''): Promise<unknown> =>
    (await fetch(`${started.base}${path}?of=${of}`)).json();

  return {
    worker,
    model: () => {
      if (!started.model) throw new Error('the model has not started');

      return started.model;
    },
    /** Ends the background core as a crash does, of the deploy that runs or an older one. */
    crash: (of?: string) => askDeploy('/__crash', of),
    /** Whether the background core has started: asking doesn't start it. */
    isUp: () => askDeploy('/__is-up'),
    /** When the deploy was whose background core answers; null while it starts. */
    background: async () => {
      // It has no cookie: 401 is core's own answer.
      const answer = await fetch(`${started.base}/core/v1/assistant/threads/none/watch`);

      await answer.text();

      return answer.status === 401 ? answer.headers.get('x-test-deploy') : null;
    },
    /** Asks a room of `erxes-live` what `./live.entry.ts` answers. */
    room: async (
      name: string,
      ask: 'begun' | 'check' | 'crash' | 'kept' | 'next-check',
      ahead = 0,
    ): Promise<unknown> => {
      const query = new URLSearchParams({ room: name, ahead: String(ahead) });

      return (await fetch(`${started.base}/__live/${ask}?${query.toString()}`)).json();
    },
    /** From now on the background core gets no alarms, as when Cloudflare started another copy. */
    replaceCore: () => askDeploy('/__replace'),
    /** What the doorbell's Worker says of itself. */
    doorbell: () => askDeploy('/__doorbell/health'),
    /** From now on the doorbell gets no alarms and no cron, as `replaceCore`. */
    replaceDoorbell: () => askDeploy('/__doorbell/__replace'),
    /** Ends the doorbell as a crash does. */
    crashDoorbell: () => askDeploy('/__doorbell/__crash'),
    /** Deploys anew, and answers when that was. */
    deploy: async ({ lags = false, ago = 0 }: TestDeploy = {}) => {
      const { times } = told;
      const at = new Date(Date.now() - ago).toISOString();

      if (times.length === deploys) throw new Error('the test makes more deploys than it said');

      await tell({ times: [...times, at], lags: lags ? times.length : null });

      return at;
    },
    /** What the object that knows the deploys does from now on, when it is asked. */
    deploysCore: (how: TestDeploys['deploysCore']) => tell({ deploysCore: how }),
    cron,
  };
};

/** `useWorkerd`, with clients for the owners of two organisations. */
export const useWorkers = (t: ReturnType<typeof useTwoOrgs>, settings?: Settings) => {
  const workers = useWorkerd(settings);

  return {
    ...workers,
    owner: () => workers.worker.client({ user: t.ids.owner, org: t.ids.org }),
    other: () => workers.worker.client({ user: t.ids.otherOwner, org: t.ids.otherOrg }),
  };
};
