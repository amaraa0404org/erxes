import { once } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { inOrder, repeatWhile } from '~/lib/sequence';
import { follow, textOf, userMessage } from './assistantChat';
import { useTestDatabase } from './db';
import { connectProvider } from './fakeModel';
import { heard, openStream } from './liveStream';
import { useTwoOrgs } from './support';
import { useWorkers, WORKER_MODEL_KEY } from './workers';

/** An answer that takes about 6 seconds to write. */
const LONG = Array.from({ length: 60 }, (_, index) => `w${index} `).join('');

/** What a call may take, also on a busy computer. */
const SLOWEST_MS = 10_000;

/** Core in Cloudflare's own runtime while it is deployed anew, and somebody always calls it. */
describe('a deploy', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const { worker, owner, model, deploy } = useWorkers(t);

  const jobs = { started: [] as string[], ended: 0 };

  const receiver = createServer((req, res) => {
    let body = '';

    req.on('data', (chunk: Buffer) => (body += chunk.toString()));
    req.on('end', () => {
      jobs.started.push(body);
      setTimeout(() => {
        jobs.ended += 1;
        res.writeHead(200).end('ok');
      }, 5000);
    });
  });

  beforeAll(async () => {
    await connectProvider(owner(), WORKER_MODEL_KEY);
    receiver.listen(0);
    await once(receiver, 'listening');
  });

  afterAll(() => {
    receiver.closeAllConnections();
    receiver.close();
  });

  /** Calls core all the time, reads and writes in turn, until stopped. */
  const keepCalling = (prefix: string) => {
    const calls: Promise<unknown>[] = [];
    const waits: number[] = [];
    let writes = 0;
    let isStopped = false;

    const call = async (run: () => Promise<unknown>) => {
      const started = Date.now();

      await run();
      waits.push(Date.now() - started);
    };

    const calling = repeatWhile(1000, async () => {
      if (calls.length % 2) calls.push(call(() => owner().customers.list({ limit: 1 })));
      else {
        const firstName = `${prefix}${writes}`;

        writes += 1;
        calls.push(call(() => owner().customers.create({ firstName })));
      }

      await sleep(300);

      return !isStopped;
    });

    return {
      stop: async () => {
        isStopped = true;
        await calling;

        const failed = (await Promise.allSettled(calls)).filter(
          ({ status }) => status === 'rejected',
        );

        const { data } = await owner().customers.list({ search: prefix, limit: 100 });
        const names = data.map((customer) => customer.firstName);

        return { failed, slowest: Math.max(...waits), writes, names };
      },
    };
  };

  /** What `/core/health` says of the deploy that runs. */
  const health = async () => (await fetch(worker.url('/core/health'))).json();

  const listen = async () =>
    openStream(worker.url('/core/v1/stream'), worker.headers(await t.token(t.ids.member)));

  /** An upload that takes 5 seconds to send. */
  const slowUpload = async () => {
    const chunk = Buffer.alloc(1000, 'erxes ');

    const { file, upload } = await owner().files.createUpload({
      name: 'slow.txt',
      contentType: 'text/plain',
      size: chunk.length * 10,
    });

    const body = new ReadableStream<Uint8Array>({
      start: async (controller) => {
        await inOrder(Array.from({ length: 10 }), async () => {
          await sleep(500);
          controller.enqueue(chunk);
        });
        controller.close();
      },
    });

    const answer = await fetch(worker.url(upload.url), {
      method: 'PUT',
      headers: { ...upload.headers, 'content-length': String(chunk.length * 10) },
      body,
      duplex: 'half',
    });

    await owner().files.complete({ id: file.id });

    return answer.status;
  };

  const addSlowWebhook = async () => {
    const address = receiver.address();

    if (!address || typeof address === 'string') throw new Error('not listening on a port');

    const { webhook } = await owner().webhooks.create({
      url: `http://127.0.0.1:${address.port}/hook`,
      eventTypes: ['core.company.created'],
    });

    return webhook.id;
  };

  it('fails no call and ends what it began, when another follows in seconds', async () => {
    const webhookId = await addSlowWebhook();

    model().script(() => ({ text: LONG, delayMs: 100 }));

    const calling = keepCalling('steady');

    await sleep(1500);

    const { threadId } = await owner().assistant.send({
      model: 'kimi-k3',
      message: userMessage('Go'),
    });

    const uploading = slowUpload();

    await owner().companies.create({ primaryName: 'Told once' });
    await vi.waitFor(() => expect(jobs.started).toHaveLength(1), { timeout: 30_000 });

    await deploy();
    await sleep(4000);
    await deploy();
    await sleep(8000);

    const { failed, slowest, writes, names } = await calling.stop();

    expect(failed).toEqual([]);
    expect(slowest).toBeLessThan(SLOWEST_MS);
    expect(names).toHaveLength(writes);
    expect(new Set(names).size).toBe(writes);
    expect(await uploading).toBe(204);

    const view = await vi.waitFor(
      () => follow(owner(), threadId, (seen) => textOf(seen).includes('w59')),
      { timeout: 20_000, interval: 500 },
    );

    expect(textOf(view)).toBe(LONG);
    // The model wrote it once: no deploy cut the answer off.
    expect(model().chats()).toHaveLength(1);

    const [delivery] = (await owner().webhooks.deliveries({ id: webhookId })).data;

    expect(delivery).toMatchObject({ responseStatus: 200, attempts: 1 });
    expect(jobs).toMatchObject({ ended: 1 });
    expect(jobs.started).toHaveLength(1);
  });

  it('ends a browser’s stream, and the next one hears of every change', async () => {
    const before = await listen();

    await before.next('hello');
    await deploy();

    const first = await owner().customers.create({ firstName: 'Said during the deploy' });

    await before.hears(`timeline:customer:${first.id}`);
    await before.ended;

    const after = await listen();

    try {
      expect((await after.next('hello')).data).toBe('{"mode":"live"}');

      const second = await owner().customers.create({ firstName: 'Said after it' });

      await after.hears(`timeline:customer:${second.id}`);
      expect(heard(after.events)).not.toContain(`timeline:customer:${first.id}`);
    } finally {
      await after.close();
    }
  });

  it('leaves the calls to the old cores while new ones start on the old code', async () => {
    const calling = keepCalling('lagging');

    await deploy({ how: 'lags' });
    await sleep(5000);
    await deploy();
    await sleep(5000);

    const { failed, slowest, writes, names } = await calling.stop();

    expect(failed).toEqual([]);
    expect(slowest).toBeLessThan(SLOWEST_MS);
    expect(new Set(names).size).toBe(writes);
  });

  it('goes on with the old cores when the new ones can’t start, until one that can', async () => {
    const calling = keepCalling('broken');

    await sleep(1500);
    await deploy({ how: 'broken' });
    await sleep(4000);
    // As the front sees it once a deploy has settled: it asks nothing first.
    await deploy({ how: 'broken', ago: 6 * 60_000 });
    await sleep(4000);
    expect(await health()).toMatchObject({ running: false });

    const version = `version of ${await deploy()}`;

    await vi.waitFor(async () => expect(await health()).toEqual({ running: true, version }), {
      timeout: 30_000,
      interval: 500,
    });

    const { failed, slowest, writes, names } = await calling.stop();

    expect(failed).toEqual([]);
    expect(slowest).toBeLessThan(SLOWEST_MS);
    expect(names).toHaveLength(writes);
    expect(new Set(names).size).toBe(writes);
  });

  it('lets a new message into a conversation the old core still has open', async () => {
    model().script(() => ({ text: 'First.' }));

    const { threadId } = await owner().assistant.send({
      model: 'kimi-k3',
      message: userMessage('One'),
    });

    await follow(owner(), threadId);
    await deploy();
    await sleep(4000);
    model().script(() => ({ text: 'Second.' }));
    await owner().assistant.send({ threadId, model: 'kimi-k3', message: userMessage('Two') });

    const view = await vi.waitFor(
      () => follow(owner(), threadId, (seen) => textOf(seen) === 'Second.'),
      { timeout: 20_000, interval: 500 },
    );

    expect(textOf(view)).toBe('Second.');
  });
});
