import { describe, expect, it, vi } from 'vite-plus/test';
import { useTestDatabase } from './db';
import { opens, useLiveKit } from './liveKit';
import { useTwoOrgs } from './support';
import { useWorkerd } from './workers';

/** Voice and video calls from core on Cloudflare's own runtime (workerd). */
describe('calls on Cloudflare Workers', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const kit = useLiveKit();
  const { worker } = useWorkerd({ vars: kit.settings, hasHyperdrive: false });
  const owner = () => worker.client({ user: t.ids.owner, org: t.ids.org });
  const member = () => worker.client({ user: t.ids.member, org: t.ids.org });

  it('opens the room, lets both people in and closes it after them', async () => {
    const { id: channelId } = await owner().chat.openDirect({ userIds: [t.ids.member] });
    const { call, url, token } = await owner().chatCalls.start({ channelId, kind: 'video' });

    expect(url).toBe(kit.settings.LIVEKIT_URL);
    expect(kit.opened).toHaveLength(1);
    expect(await opens(token)).toMatchObject({
      sub: t.ids.owner,
      video: { room: kit.opened[0], roomJoin: true },
    });

    const joined = await member().chatCalls.join({ id: call.id });

    expect(await opens(joined.token)).toMatchObject({
      sub: t.ids.member,
      video: { room: kit.opened[0] },
    });

    await member().chatCalls.leave({ id: call.id });
    await vi.waitFor(() => expect(kit.closed).toEqual(kit.opened), { timeout: 30_000 });
    expect((await owner().chatCalls.live()).data).toEqual([]);
  });
});
