import { sql } from 'drizzle-orm';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { afterAll, beforeAll } from 'vite-plus/test';
import { allWorkspaces } from '~/modules/organizations/workspaces.service';
import { useAutomations } from './automations.fixture';
import { adminDb } from './db';

/** The jobs an organisation has waiting, held or not. */
export const waitingOf = async (orgId: string) => {
  const { rows } = await adminDb().execute<{ name: string; blocked: boolean }>(sql`
    select name, blocked from core_queue.job
    where data->>'orgId' = ${orgId} and state < 'active' order by name
  `);

  return rows;
};

/** What waits for the organisation was due this many hours ago. */
export const age = (orgId: string, hours: number) =>
  adminDb().execute(sql`
    update core_queue.job set start_after = now() - make_interval(hours => ${hours})
    where data->>'orgId' = ${orgId} and state < 'active'
  `);

/** This many hours go by while the organisation is closed: everything with a time is that much older. */
export const passWhileClosed = async (orgId: string, hours: number) => {
  const earlier = (column: string) =>
    sql`${sql.identifier(column)} = ${sql.identifier(column)} - make_interval(hours => ${hours})`;

  await adminDb().execute(sql`
    update core_queue.job set ${earlier('start_after')}
    where data->>'orgId' = ${orgId} and state < 'active'
  `);

  for (const [table, column] of [
    ['core_entitlements', 'closed_at'],
    ['core_automation_runs', 'waiting_until'],
    ['core_agent_escalations', 'expires_at'],
    ['core_auth_tokens', 'expires_at'],
    ['core_oauth_refresh_tokens', 'expires_at'],
  ] as const) {
    await adminDb().execute(
      sql`update ${sql.identifier(table)} set ${earlier(column)} where org_id = ${orgId}`,
    );
  }
};

/** Acme and Globex (`useAutomations`), a system that takes posts, and Acme's closing and opening. */
export const useClosing = () => {
  const t = useAutomations();

  const posted: { paths: string[]; then: (() => Promise<unknown>) | null } = {
    paths: [],
    then: null,
  };

  const receiver = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      posted.paths.push(req.url ?? '');
      void (posted.then?.() ?? Promise.resolve()).then(() => res.end('{"ok":true}'));
    });
  });

  let base = '';

  beforeAll(async () => {
    receiver.listen(0);
    await once(receiver, 'listening');

    const address = receiver.address();

    if (!address || typeof address === 'string') throw new Error('not listening on a port');

    base = `http://127.0.0.1:${address.port}`;
  });

  afterAll(() => new Promise<void>((resolve) => receiver.close(() => resolve())));

  return {
    ...t,
    posted,
    receiverUrl: (path: string) => `${base}${path}`,
    close: () => allWorkspaces.setStatus(t.ids.org, 'suspended', { reason: 'Unpaid' }),
    open: () => allWorkspaces.setStatus(t.ids.org, 'active'),
  };
};
