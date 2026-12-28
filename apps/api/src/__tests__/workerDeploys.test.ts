import { once } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { inOrder, repeatWhile } from '~/lib/sequence';
import { follow, textOf, userMessage } from './assistantChat';
import { useTestDatabase } from './db';
import { connectProvider } from './fakeModel';
import { openStream } from './liveStream';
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
  const { worker, owner, model, deploy, cron, crash, doorbell } = useWorkers(t, { deploys: 6 });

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

  const listen = async () =>
    openStream(worker.url('/core/v1/stream'), worker.headers(await t.token(t.ids.member)));

  /** The doorbell gives its jobs to the deploy made then. */
  const settles = (at: string) =>
    vi.waitFor(async () => expect(await doorbell()).toMatchObject({ jobs: `version of ${at}` }), {
      timeout: 30_000,
      interval: 500,
    });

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

  /** A browser's stream that hears what changes during and after `change`: what else it was told. */
  const toldThrough = async (change: () => Promise<unknown>) => {
    const stream = await listen();

    const hears = async (firstName: string) => {
      const { id } = await owner().customers.create({ firstName });

      await stream.hears(`timeline:customer:${id}`);
    };

    try {
      expect((await stream.next('hello')).data).toMatchObject({ mode: 'live' });

      const changing = change();

      await hears('Said meanwhile');
      await changing;
      await hears('Said after it');

      return stream.events.map(({ event }) => event).filter((event) => event !== 'changed');
    } finally {
      await stream.close();
    }
  };

  it('leaves a browser’s stream as it is', async () => {
    const told = await toldThrough(async () => {
      const at = await deploy();

      await cron();
      await settles(at);
    });

    expect(told).toEqual(['hello']);
  });

  it('is what answers at once, also while an agent goes on with the old code', async () => {
    model().script(() => ({ text: LONG, delayMs: 100 }));

    const { threadId } = await owner().assistant.send({
      model: 'kimi-k3',
      message: userMessage('Go'),
    });

    const calling = keepCalling('lagging');
    const version = `version of ${await deploy()}`;

    expect(await (await fetch(worker.url('/core/health'))).json()).toEqual({
      running: true,
      version,
    });

    const view = await follow(owner(), threadId, (seen) => textOf(seen).includes('w59'));

    expect(textOf(view)).toBe(LONG);

    const { failed, slowest, writes, names } = await calling.stop();

    expect(failed).toEqual([]);
    expect(slowest).toBeLessThan(SLOWEST_MS);
    expect(new Set(names).size).toBe(writes);
  });

  it('leaves it so too when its agents crash', async () => {
    expect(await toldThrough(() => crash())).toEqual(['hello']);
  });

  it('lets a new message into a conversation an agent on the old code still has open', async () => {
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
