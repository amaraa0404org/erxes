import { createServer, type Server } from 'node:http';
import { once } from 'node:events';
import { jwtVerify } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { useTestDatabase } from './db';
import { useWorkspaces } from './workspaces.fixture';

const SECRET = 'billing-test-secret-0123456789abcdef';

interface Received {
  path: string;
  authorization: string;
  body: unknown;
}

describe('billing for the request’s organisation', () => {
  useTestDatabase();

  const t = useWorkspaces();
  const received: Received[] = [];
  let billing: Server | undefined;
  let answer = { status: 200, body: JSON.stringify({ plan: 'pro' }) };
  const saved = { ...config.billing };

  beforeAll(async () => {
    billing = createServer((req, res) => {
      const chunks: Buffer[] = [];

      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        received.push({
          path: req.url ?? '',
          authorization: req.headers.authorization ?? '',
          body: JSON.parse(Buffer.concat(chunks).toString('utf8')),
        });
        res.writeHead(answer.status, { 'content-type': 'application/json' }).end(answer.body);
      });
    }).listen(0, '127.0.0.1');
    await once(billing, 'listening');

    const address = billing.address();

    if (address === null || typeof address === 'string') throw new Error('no billing port');

    Object.assign(config.billing, { url: `http://127.0.0.1:${address.port}`, secret: SECRET });
  });

  afterAll(() => {
    Object.assign(config.billing, saved);
    billing?.close();
  });

  /** The claims of the last assertion billing received, checked as billing checks them. */
  const lastClaims = async () => {
    const token = received.at(-1)?.authorization.replace(/^Bearer /, '') ?? '';

    const { payload, protectedHeader } = await jwtVerify(token, new TextEncoder().encode(SECRET), {
      algorithms: ['HS256'],
      issuer: 'erxes-core',
      audience: 'erxes-billing',
    });

    return { ...payload, alg: protectedHeader.alg };
  };

  it('passes the operation on with a one-minute assertion of the live member', async () => {
    const pat = await t.patEverywhere();

    expect((await pat.api.workspaces.list({})).billingEnabled).toBe(true);
    await expect(
      pat.api.workspaces.billing({
        organizationId: t.ids.acme,
        operation: 'summary',
        input: { month: '2026-12' },
      }),
    ).resolves.toEqual({ plan: 'pro' });
    expect(received.at(-1)).toMatchObject({
      path: `/v1/organizations/${t.ids.acme}/billing`,
      body: { operation: 'summary', input: { month: '2026-12' } },
    });

    const owner = await lastClaims();

    expect(owner).toMatchObject({ sub: t.ids.patAcme, org: t.ids.acme, owner: true, members: 1 });
    expect(Number(owner.exp) - Number(owner.iat)).toBeLessThanOrEqual(60);

    // In Globex Pat is a member, and Globex has two seats.
    await pat.inOrg(t.ids.globex).workspaces.billing({
      organizationId: t.ids.globex,
      operation: 'summary',
      input: {},
    });
    expect(await lastClaims()).toMatchObject({
      sub: t.ids.patGlobex,
      org: t.ids.globex,
      owner: false,
      members: 2,
    });
  });

  it('never acts for an organisation the request is not in', async () => {
    const pat = await t.patEverywhere();
    const before = received.length;

    await expect(
      pat.api.workspaces.billing({ organizationId: t.ids.globex, operation: 'summary', input: {} }),
    ).rejects.toMatchObject({ status: 403, code: 'WORKSPACE_UNAVAILABLE' });
    await expect(
      pat.inOrg(t.ids.initech).workspaces.billing({
        organizationId: t.ids.initech,
        operation: 'summary',
        input: {},
      }),
    ).rejects.toMatchObject({ code: 'WORKSPACE_UNAVAILABLE' });
    expect(received).toHaveLength(before);
  });

  it("passes billing's refusals on, and says when billing is unavailable", async () => {
    const pat = await t.patAtAcme();

    const call = () =>
      pat.api.workspaces.billing({ organizationId: t.ids.acme, operation: 'cancel', input: {} });

    answer = { status: 403, body: JSON.stringify({ message: 'Only the owner can cancel' }) };
    await expect(call()).rejects.toMatchObject({
      status: 400,
      code: 'BILLING_REFUSED',
      message: 'Only the owner can cancel',
      data: { status: 403 },
    });

    answer = { status: 502, body: '{}' };
    await expect(call()).rejects.toMatchObject({ status: 503, code: 'BILLING_UNAVAILABLE' });

    answer = { status: 200, body: '[1, 2]' };
    await expect(call()).rejects.toMatchObject({ code: 'BILLING_UNAVAILABLE' });

    answer = { status: 200, body: JSON.stringify({ plan: 'pro' }) };
    Object.assign(config.billing, { secret: undefined });

    try {
      await expect(call()).rejects.toMatchObject({ code: 'BILLING_UNAVAILABLE' });
      expect((await pat.api.workspaces.list({})).billingEnabled).toBe(false);
    } finally {
      Object.assign(config.billing, { secret: SECRET });
    }
  });
});
