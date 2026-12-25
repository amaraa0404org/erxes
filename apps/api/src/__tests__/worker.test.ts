import { once } from 'node:events';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { createTestHarness, experimental_readRawConfig } from 'wrangler';
import { config } from '~/config';
import { hashPassword } from '~/lib/crypto';
import { createOrganization } from '~/modules/organizations/organizations.service';
import { chat, userMessage } from './assistantChat';
import { testDatabaseUrl, useTestDatabase } from './db';
import { connectProvider, fakeModel, inSteps } from './fakeModel';
import { TEST_RUNTIME_ROLE } from './globalSetup';
import { openStream } from './liveStream';
import { HR_SECRET } from './plugin';
import { clientsOf, type CoreClient, useTwoOrgs } from './support';

const api = resolve(import.meta.dirname, '../..');

const KEY = 'fake-kimi-key-for-tests-0022';

/** The settings core's Worker deploys with, on the test's entry and database. */
const coreWorker = (modelUrl: string) => {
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
    },
  };
};

const names = async (as: CoreClient) =>
  (await as.customers.list({})).data.map((customer) => customer.firstName);

/** Core and the compute runner in Cloudflare's own runtime (workerd), on this file's database. */
describe('core on Cloudflare Workers', () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const harness = createTestHarness();
  let base = '';
  let model: Awaited<ReturnType<typeof fakeModel>>;

  const worker = clientsOf(() => base);
  const owner = () => worker.client({ user: t.ids.owner, org: t.ids.org });
  const other = () => worker.client({ user: t.ids.otherOwner, org: t.ids.otherOrg });

  beforeAll(async () => {
    model = await fakeModel(KEY);
    await harness.update({
      root: api,
      workers: [
        { config: coreWorker(model.url) },
        { configPath: resolve(api, 'wrangler.compute.jsonc') },
      ],
    });

    const { url } = await harness.listen();

    base = url.origin;
    await harness.getWorker('erxes-core').scheduled({ cron: '* * * * *' });
  });

  afterAll(async () => {
    await harness.close();
    await model.close();
  });

  const upload = async (as: CoreClient, bytes: Buffer) => {
    const started = await as.files.createUpload({
      name: 'notes.txt',
      contentType: 'text/plain',
      size: bytes.length,
    });

    const put = async (body: Buffer) => {
      const answer = await fetch(worker.url(started.upload.url), {
        method: 'PUT',
        headers: started.upload.headers,
        body,
      });

      return answer.status;
    };

    return { id: started.file.id, put };
  };

  it('serves two organisations at once, each its own records', async () => {
    await Promise.all([
      owner().customers.create({ firstName: 'Acme only' }),
      other().customers.create({ firstName: 'Globex only' }),
    ]);

    const lists = await Promise.all(
      Array.from({ length: 10 }, (_, index) => names(index % 2 ? other() : owner())),
    );

    lists.forEach((list, index) => expect(list).toEqual([index % 2 ? 'Globex only' : 'Acme only']));
  });

  it('signs in with a password saved in Node', async () => {
    const member = { email: 'saved@initech.mn', password: 'saved-in-node-1' };
    const passwordHash = await hashPassword(member.password);

    await createOrganization({
      subdomain: 'initech',
      name: 'Initech',
      owner: { email: member.email, passwordHash },
    });

    const signIn = (password: string) =>
      worker.client().auth.signIn({ email: member.email, password, subdomain: 'initech' });

    expect(await signIn(member.password)).toMatchObject({ user: { email: member.email } });
    await expect(signIn('wrong')).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });

  it('serves plugins, whose tokens name their organisation', async () => {
    const plugin = worker.client({ plugin: HR_SECRET, org: t.ids.org });
    const customer = await owner().customers.create({ firstName: 'Hired' });

    const target = { targetType: 'customer', targetId: customer.id } as const;

    await plugin.activities.create({ ...target, type: 'hr.contract.signed', summary: 'Signed' });

    expect((await owner().activities.list({ ...target, source: 'hr' })).data).toHaveLength(1);
  });

  it('tells a browser what another member changed', async () => {
    const stream = await openStream(
      worker.url('/core/v1/stream'),
      worker.headers(await t.token(t.ids.member)),
    );

    try {
      expect((await stream.next('hello')).data).toBe('{"mode":"live"}');

      const customer = await owner().customers.create({ firstName: 'Seen' });

      await stream.hears(`timeline:customer:${customer.id}`);
    } finally {
      await stream.close();
    }
  });

  it('keeps uploads in the bucket bound to it, each link used once', async () => {
    const bytes = Buffer.alloc(2_000_000, 'erxes ');
    const file = await upload(owner(), bytes);

    expect(await file.put(bytes.subarray(1))).toBe(400);
    expect(await file.put(bytes)).toBe(204);
    expect(await file.put(bytes)).toBe(409);

    await owner().files.complete({ id: file.id });

    const { downloadUrl } = await owner().files.get({ id: file.id });
    const download = await fetch(worker.url(downloadUrl ?? ''));

    expect(Buffer.from(await download.arrayBuffer()).equals(bytes)).toBe(true);
  });

  it('runs background jobs, which reach other servers', async () => {
    const received: string[] = [];

    const receiver = createServer((req, res) => {
      req.on('data', (chunk: Buffer) => received.push(chunk.toString()));
      req.on('end', () => res.writeHead(410).end('gone'));
    }).listen(0);

    await once(receiver, 'listening');

    const address = receiver.address();

    if (!address || typeof address === 'string') throw new Error('not listening on a port');

    const { webhook } = await owner().webhooks.create({
      url: `http://127.0.0.1:${address.port}/hook`,
      eventTypes: ['core.company.created'],
    });

    await owner().companies.create({ primaryName: 'Told' });

    const delivery = await vi.waitFor(
      async () => {
        const [last] = (await owner().webhooks.deliveries({ id: webhook.id })).data;

        if (!last?.attempts) throw new Error('not delivered yet');

        return last;
      },
      { timeout: 20_000, interval: 200 },
    );

    receiver.closeAllConnections();
    receiver.close();

    expect(delivery).toMatchObject({ responseStatus: 410, responseBody: 'gone' });
    expect(received.join('')).toContain('core.company.created');
  });

  it("answers in the assistant, whose programs run in the compute runner's Worker", async () => {
    await connectProvider(owner(), KEY);
    model.script(
      inSteps(
        { tool: 'runCode', input: { code: 'return [1, 2, 3].map((n) => n * 7)' } },
        {
          text: 'Done.',
        },
      ),
    );
    await chat(owner(), { model: 'kimi-k3', message: userMessage('Work it out') });

    expect(model.lastToolResult()).toContain('[7,14,21]');
  });

  it.each([
    ['uses up its memory', 'const all = []; for (;;) all.push(new Array(100000).fill(1.5));'],
    ['never ends', 'for (;;) {}'],
  ])('stops a program that %s', async (_what, code) => {
    model.script(inSteps({ tool: 'runCode', input: { code } }, { text: 'Stopped.' }));
    await chat(owner(), { model: 'kimi-k3', message: userMessage('Go') }, undefined, 30_000);

    expect(model.lastToolResult()).toMatch(/OUT_OF_MEMORY|TIMEOUT/);
  });
});
