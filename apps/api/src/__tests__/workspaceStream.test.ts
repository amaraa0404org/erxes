import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { useTestDatabase } from './db';
import { aMinuteLater, openStream } from './liveStream';
import { useWorkspaces } from './workspaces.fixture';

describe('live updates in a linked organisation (?erxesOrg=)', () => {
  useTestDatabase();

  const t = useWorkspaces();

  // The stream re-checks its member every minute: these tests move that minute along.
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] }));
  afterEach(() => vi.useRealTimers());

  const streamOf = async (cookie: string, org: string) =>
    openStream(t.server.url(`/core/v1/stream?erxesOrg=${org}`), { cookie });

  it('opens for a linked organisation only', async () => {
    const pat = await t.linkedPat();
    const linked = await streamOf(pat.cookie(), t.ids.globex);
    const other = await streamOf(pat.cookie(), t.ids.initech);

    await linked.next('hello');
    expect(other.status).toBe(403);

    await linked.close();
    await other.close();
  });

  it('says goodbye when the organisation is unlinked', async () => {
    const pat = await t.linkedPat();
    const open = await streamOf(pat.cookie(), t.ids.globex);

    await open.next('hello');
    await pat.api.workspaces.unlink({ organizationId: t.ids.globex });
    await aMinuteLater();

    expect(JSON.parse((await open.next('bye')).data)).toEqual({ reason: 'session-ended' });
    await open.close();
  });
});
