import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { useTestDatabase } from './db';
import { aMinuteLater, openStream } from './liveStream';
import { useWorkspaces } from './workspaces.fixture';

describe('live updates in one of my workspaces (?erxesOrg=)', () => {
  useTestDatabase();

  const t = useWorkspaces();

  // The stream re-checks its member every minute: these tests move that minute along.
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] }));
  afterEach(() => vi.useRealTimers());

  const streamOf = async (cookie: string, org: string) =>
    openStream(t.server.url(`/core/v1/stream?erxesOrg=${org}`), { cookie });

  it('opens for a workspace of mine only', async () => {
    const pat = await t.patEverywhere();
    const mine = await streamOf(pat.cookie(), t.ids.globex);
    const other = await streamOf(pat.cookie(), t.ids.initech);

    await mine.next('hello');
    expect(other.status).toBe(403);

    await mine.close();
    await other.close();
  });

  it('says goodbye when I leave the workspace', async () => {
    const pat = await t.patEverywhere();
    const open = await streamOf(pat.cookie(), t.ids.globex);

    await open.next('hello');
    await pat.api.personal.leave({ organizationId: t.ids.globex });
    await aMinuteLater();

    expect(JSON.parse((await open.next('bye')).data)).toEqual({ reason: 'session-ended' });
    await open.close();
  });
});
