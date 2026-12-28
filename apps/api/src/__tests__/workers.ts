import { resolve } from 'node:path';
import { afterAll, beforeAll } from 'vite-plus/test';
import { createTestHarness } from 'wrangler';
import type { Conversation } from '~/modules/agents/agentHost';
import type { LiveSignal } from '~/modules/live/signals';
import { objectName } from '~/worker/agents/agentRooms';
import { fakeModel } from './fakeModel';
import { clientsOf, type useTwoOrgs } from './support';
import { type TestDeploys, UNTOLD } from './workerDeployed';
import { API, nameOf, type Settings, workersOf } from './workerSettings';

interface TestDeploy {
  /** Every agent starts anew at once, also in the middle of an answer. */
  isAtOnce?: boolean;
}

export const WORKER_MODEL_KEY = 'fake-kimi-key-for-tests-0022';

/** Core, the doorbell, browsers' rooms and the compute runner in Cloudflare's own runtime (workerd), on the file's database. */
export const useWorkerd = (settings: Settings = {}) => {
  const { deploys = 1, discordGateway } = settings;
  const harness = createTestHarness();
  const started: { base: string; model?: Awaited<ReturnType<typeof fakeModel>> } = { base: '' };
  const worker = clientsOf(() => started.base);

  // The first deploy settled an hour ago.
  let told: TestDeploys = {
    ...UNTOLD,
    times: [new Date(Date.now() - 60 * 60_000).toISOString()],
  };

  const tell = async (next: Partial<TestDeploys>) => {
    told = { ...told, ...next };
    await fetch(`${started.base}/__deploys`, { method: 'POST', body: JSON.stringify(told) });
  };

  /** Cron's calls, as each minute: core's, and those of the Workers beside it. */
  const cron = async () => {
    const names = [
      nameOf(told.times.length - 1),
      'erxes-doorbell',
      ...(discordGateway ? ['erxes-discord'] : []),
    ];

    await Promise.all(
      names.map((name) => harness.getWorker(name).scheduled({ cron: '* * * * *' })),
    );
  };

  beforeAll(async () => {
    const model = await fakeModel(WORKER_MODEL_KEY);

    started.model = model;
    await harness.update({
      root: API,
      workers: [
        ...workersOf(settings, model.url).map((config) => ({ config })),
        { configPath: resolve(API, 'wrangler.compute.jsonc') },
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

  const ask = async (path: string, asked: Record<string, string> = {}): Promise<unknown> =>
    (await fetch(`${started.base}${path}?${new URLSearchParams(asked).toString()}`)).json();

  /** Ends the agents of a deploy as a crash does; by default the one that runs. */
  const crash = ({ of = '', losesAlarm = false } = {}) =>
    ask('/__crash', { of, ...(losesAlarm ? { 'loses-alarm': 'true' } : {}) });

  return {
    worker,
    model: () => {
      if (!started.model) throw new Error('the model has not started');

      return started.model;
    },
    crash,
    /** The names of the agents that began in the running deploy since the last crash. */
    agents: () => ask('/__begun'),
    /** When Cloudflare calls the object of a conversation next: null when nothing wakes it. */
    nextAlarm: (conversation: Conversation) =>
      ask('/__next-alarm', { name: objectName(conversation) }),
    /** Tells the object of a conversation what is announced, as the doorbell does: null when it fails. */
    tellAgent: async (conversation: Conversation, signals: LiveSignal[]): Promise<unknown> => {
      const asked = new URLSearchParams({ name: objectName(conversation) }).toString();

      const answer = await fetch(`${started.base}/__tell?${asked}`, {
        method: 'POST',
        body: JSON.stringify(signals),
      });

      return answer.json();
    },
    /** From now on the agents get no alarms, as when Cloudflare started other copies. */
    replaceAgents: () => ask('/__replace'),
    /** The messages that a background core of before agents had their own objects was handed. */
    handed: () => ask('/__handed', { of: told.times[0] ?? '' }),
    /** What a deploy's background core of before is told: whether it still runs. */
    turnOf: (of: string) => ask('/__turn', { of }),
    /** Asks a room of `erxes-live` what `./live.entry.ts` answers. */
    room: (
      name: string,
      what: 'begun' | 'check' | 'crash' | 'kept' | 'next-check',
      ahead = 0,
    ): Promise<unknown> => ask(`/__live/${what}`, { room: name, ahead: String(ahead) }),
    /** What the doorbell's Worker says of itself. */
    doorbell: () => ask('/__doorbell/health'),
    /** From now on the doorbell gets no alarms and no cron, as `replaceAgents`. */
    replaceDoorbell: () => ask('/__doorbell/__replace'),
    /** Ends the doorbell as a crash does. */
    crashDoorbell: () => ask('/__doorbell/__crash'),
    /** What the doorbell does from now on when an agent says that it is open. */
    doorbellFault: (how: TestDeploys['doorbell']) => tell({ doorbell: how }),
    /** What the Worker of Discord's connections says of itself, or what `./discord.entry.ts` answers. */
    discord: (what: 'health' | '__crash' | '__next-alarm' | '__replace') =>
      ask(`/__discord/${what}`),
    /** Deploys anew, and answers when that was. */
    deploy: async ({ isAtOnce = false }: TestDeploy = {}) => {
      const { times } = told;
      const at = new Date().toISOString();

      if (times.length === deploys) throw new Error('the test makes more deploys than it said');

      await tell({ times: [...times, at], isAtOnce });

      if (isAtOnce) await crash({ of: times.at(-1) ?? '' });

      return at;
    },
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
