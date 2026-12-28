import { describe, expect, it, vi } from 'vite-plus/test';
import { config } from '~/config';
import { WORKSPACES_COOKIE, WORKSPACES_TOKEN } from '~/http/workspacesCookie';
import { signJwt } from '~/lib/signing';
import { useTestDatabase } from './db';
import { notify } from './inbox.fixture';
import { heard, openStream } from './liveStream';
import { useWorkerd } from './workers';
import { useWorkspaces } from './workspaces.fixture';

/** Each workspace has a core of its own, and the person's stream is in neither. */
describe('a person’s live updates on Cloudflare Workers', () => {
  useTestDatabase();

  const t = useWorkspaces();
  const { worker } = useWorkerd({ CORE_MULTI_ORG: 'true', APP_URL: config.app.url });

  it('come from the cores of both their workspaces', { timeout: 60_000 }, async () => {
    const [atAcme = ''] = await notify(t.ids.acme, t.ids.patAcme, 'At Acme');
    const [atGlobex = ''] = await notify(t.ids.globex, t.ids.patGlobex, 'At Globex');
    const pat = await t.patEverywhere();

    // What a browser has beside its session: which workspaces the route may send a call to.
    const workspaces = await signJwt(
      { orgs: [t.ids.acme, t.ids.globex] },
      { ...WORKSPACES_TOKEN, subject: 'pat', expiresInSeconds: 60 },
    );

    const stream = await openStream(worker.url('/core/v1/personal/stream'), {
      cookie: `${pat.cookie()}; ${WORKSPACES_COOKIE}=${workspaces}`,
      referer: worker.url(`/o/${t.ids.acme}/inbox`),
    });

    const inboxes = () => heard(stream.events).filter((topic) => topic === 'inbox').length;

    try {
      await stream.next('hello', (message) => message.data === '{"mode":"live"}');

      const acme = worker.client({ user: t.ids.patAcme, org: t.ids.acme });

      await acme.notifications.markRead({ ids: [atAcme] });
      await vi.waitFor(() => expect(inboxes()).toBe(1), 8000);

      const globex = worker.client({ user: t.ids.patGlobex, org: t.ids.globex });

      await globex.notifications.markRead({ ids: [atGlobex] });
      await vi.waitFor(() => expect(inboxes()).toBe(2), 8000);
    } finally {
      await stream.close();
    }
  });
});
