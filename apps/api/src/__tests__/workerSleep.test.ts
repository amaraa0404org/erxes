import { setTimeout as sleep } from 'node:timers/promises';
import { describe, expect, it, vi } from 'vite-plus/test';
import { BACKGROUND, coreOfOrg } from '~/worker/route';
import { useTestDatabase } from './db';
import { openStream } from './liveStream';
import { useTwoOrgs } from './support';
import { useWorkers } from './workers';

/** Its connections close after 30 seconds, and Cloudflare stops it 10 seconds later. */
const ASLEEP_MS = 50_000;

describe('a core nobody uses', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const { worker, deploy, crashCore, cron } = useWorkers(t);

  const ask = async (
    path: string,
    token?: string,
    init: { method?: string; headers?: Record<string, string>; body?: string } = {},
  ) => {
    const answer = await fetch(worker.url(path), {
      ...init,
      headers: { ...(token && worker.headers(token)), ...init.headers },
    });

    expect(answer.ok).toBe(true);

    return { name: answer.headers.get('x-test-core'), copy: answer.headers.get('x-test-copy') };
  };

  /** Which core answers a read. */
  const read = async (token: string) => (await ask('/core/v1/auth/me', token)).name;

  /** Which start of an organisation's own core answers: only that one writes. */
  const core = async (token: string, headers: Record<string, string> = {}) => {
    const { copy } = await ask('/core/v1/customers', token, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ firstName: 'Ann' }),
    });

    return copy;
  };

  /** Core's health, once the deploy runs: its background core works and a public one is ready. */
  const healthOnceItRuns = () =>
    vi.waitFor(
      async () => {
        const answer: unknown = await (await fetch(worker.url('/core/health'))).json();

        expect(answer).toMatchObject({ running: true });

        return answer;
      },
      { timeout: 20_000, interval: 200 },
    );

  it('sleeps, unless a person called it lately', async () => {
    const program = await t.token(t.ids.owner);
    const person = await t.token(t.ids.otherOwner, t.ids.otherOrg);

    const first = await Promise.all([
      core(program),
      core(person, { 'sec-fetch-site': 'same-origin' }),
    ]);

    expect(await Promise.all([core(program), core(person)])).toEqual(first);
    await sleep(ASLEEP_MS);

    const [asleep, awake] = await Promise.all([core(program), core(person)]);

    expect(asleep).not.toBe(first[0]);
    expect(awake).toBe(first[1]);
  });

  it('has the background core answer reads while it starts', async () => {
    const person = await t.token(t.ids.owner);

    await deploy({ how: 'sleepy', ago: 10 * 60_000 });
    await cron();
    await healthOnceItRuns();

    const [first, second] = await Promise.all([read(person), read(person), core(person)]);

    expect(first).toContain(`/${BACKGROUND}`);
    expect(second).toBe(first);
    expect(await read(person)).toContain(`/${coreOfOrg(t.ids.org)}`);
  });

  it('has the background core begin its work when a read starts it, before cron does', async () => {
    const at = await deploy();

    await read(await t.token(t.ids.otherOwner, t.ids.otherOrg));
    expect(await healthOnceItRuns()).toMatchObject({ version: `version of ${at}` });
  });

  it('ends its streams when its background core started anew on newer code', async () => {
    const stream = await openStream(
      worker.url('/core/v1/stream'),
      worker.headers(await t.token(t.ids.member)),
    );

    await stream.next('hello');
    await deploy();
    await crashCore(BACKGROUND, stream.deploy ?? '');
    await expect(stream.ended).resolves.toBeUndefined();
  });
});
