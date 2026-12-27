import { CORE_API_PREFIX } from '@erxes/core-contract';
import pino from 'pino';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { loggerOptions } from '~/logger';
import { allWorkspaces } from '~/modules/organizations/workspaces.service';
import { READ_CONTACTS } from './apiKeySupport';
import { siteOrigin, useCustomers } from './customerAuth.fixture';
import { useTestDatabase } from './db';

const Line = z.looseObject({
  msg: z.string(),
  level: z.number(),
  code: z.string().optional(),
  requestId: z.string().optional(),
  res: z.looseObject({ statusCode: z.number() }).optional(),
});

const INFO = 30;
const WARN = 40;
const ERROR = 50;

/** The line that ends a call a closed workspace refused. */
const ENDED = {
  msg: 'request completed',
  level: WARN,
  code: 'WORKSPACE_PAUSED',
  res: { statusCode: 503 },
};

const json = (body: unknown, headers: Record<string, string>): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

describe('what the log says of a 503', { timeout: 240_000 }, () => {
  useTestDatabase();

  const lines: string[] = [];

  const t = useCustomers(
    pino({ ...loggerOptions, level: 'info' }, { write: (line) => lines.push(line) }),
  );

  let key = '';
  let calls = 0;

  /** Sends the call and gives its lines, once the one that ends it is written. */
  const linesOf = async (path: string, init: RequestInit) => {
    const id = `req-closed-logs-${++calls}`;
    const headers = { ...Object.fromEntries(new Headers(init.headers)), 'x-request-id': id };
    const { status } = await fetch(t.url(`${CORE_API_PREFIX}${path}`), { ...init, headers });

    const written = () =>
      lines.map((line) => Line.parse(JSON.parse(line))).filter((line) => line.requestId === id);

    await vi.waitFor(() => expect(written().some((line) => line.res)).toBe(true));

    return { status, lines: written() };
  };

  beforeAll(async () => {
    const made = await t.owner().apiKeys.create({
      ...READ_CONTACTS,
      name: 'Sync',
      lifetimeDays: null,
    });

    key = made.key;
  });

  it('is an error where something of ours is missing', async () => {
    const origin = siteOrigin();

    const { status, lines: written } = await linesOf(
      '/portal/contact',
      json(
        { name: 'Nomin', email: 'nomin@x.mn', message: 'Do you have a room for two?' },
        { origin, 'x-portal-token': await t.tradeKey(t.keys.acme, origin) },
      ),
    );

    expect(status).toBe(503);
    // The procedure's line and the request's.
    expect(written).toMatchObject([{ level: ERROR }, { level: ERROR, msg: 'request errored' }]);
  });

  it('is an answer where a workspace is closed: written, with its code, and no error', async () => {
    await allWorkspaces.setStatus(t.ids.org, 'suspended', { reason: 'Unpaid' });

    const bearer = { authorization: `Bearer ${key}` };

    const outside = await linesOf('/customers', { headers: bearer });
    const mcp = await linesOf('/mcp', json({ jsonrpc: '2.0', id: 1, method: 'ping' }, bearer));

    // Refused by a procedure, so oRPC's logging plugin writes a line of its own.
    const procedure = await linesOf(
      '/portal-auth/token',
      json({ key: t.keys.acme }, { origin: siteOrigin() }),
    );

    expect([outside.status, mcp.status, procedure.status]).toEqual([503, 503, 503]);
    expect(outside.lines).toMatchObject([ENDED]);
    expect(mcp.lines).toMatchObject([ENDED]);
    expect(procedure.lines).toMatchObject([
      { level: INFO, code: 'WORKSPACE_PAUSED', status: 503 },
      ENDED,
    ]);
  });
});
