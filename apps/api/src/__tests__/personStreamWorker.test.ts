import { setTimeout as sleep } from 'node:timers/promises';
import { accounts } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vite-plus/test';
import { config } from '~/config';
import { adminDb, useTestDatabase } from './db';
import { NARA, notify } from './inbox.fixture';
import { heard, openStream } from './liveStream';
import { signUp } from './people';
import { useWorkerd } from './workers';
import { useWorkspaces } from './workspaces.fixture';

const accountOf = async (email: string) => {
  const [account] = await adminDb().select().from(accounts).where(eq(accounts.email, email));

  return account?.id;
};

describe('a person’s live updates on Cloudflare Workers', () => {
  useTestDatabase();

  const t = useWorkspaces();

  const { worker, room } = useWorkerd({
    vars: { CORE_MULTI_ORG: 'true', APP_URL: config.app.url },
  });

  it('come from both their workspaces', { timeout: 60_000 }, async () => {
    const [atAcme = ''] = await notify(t.ids.acme, t.ids.patAcme, 'At Acme');
    const [atGlobex = ''] = await notify(t.ids.globex, t.ids.patGlobex, 'At Globex');
    const pat = await t.patEverywhere();

    const stream = await openStream(worker.url('/core/v1/personal/stream'), {
      cookie: pat.cookie(),
      referer: worker.url(`/o/${t.ids.acme}/inbox`),
    });

    const inboxes = () => heard(stream.events).filter((topic) => topic === 'inbox').length;

    try {
      await stream.next('hello', ({ data }) => data.mode === 'live');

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

  it('name their invitations, and the workspaces they join and leave', async () => {
    const registration = config.auth.registration;

    config.auth.registration = true;

    const nara = t.server.browser();

    await signUp(nara.api, NARA);
    config.auth.registration = registration;

    const stream = await openStream(worker.url('/core/v1/personal/stream'), {
      cookie: nara.cookie(),
    });

    const times = (topic: string) => heard(stream.events).filter((each) => each === topic).length;

    try {
      await stream.next('hello', ({ data }) => data.mode === 'live');

      const { id } = await (await t.patAtAcme()).api.users.invite({ email: NARA.email });

      await stream.hears('invitations');
      expect(times('workspaces')).toBe(0);

      // The room asks core which workspaces they have now, and hears of this one from then on.
      await nara.api.personal.acceptInvitation({ organizationId: t.ids.acme });
      await stream.hears('workspaces');
      expect(await room(`person:${await accountOf(NARA.email)}`, 'kept')).toContain(t.ids.acme);
      await notify(t.ids.acme, id, 'Welcome');
      await stream.hears('inbox');

      const joined = times('workspaces');
      const inboxes = times('inbox');

      await nara.api.personal.leave({ organizationId: t.ids.acme });
      await vi.waitFor(() => expect(times('workspaces')).toBeGreaterThan(joined), 8000);
      await notify(t.ids.acme, id, 'Not theirs any more');
      await sleep(1000);
      expect(times('inbox')).toBe(inboxes);
    } finally {
      await stream.close();
    }
  });

  it('and their session reach the workspace a page is in, with no other cookie', async () => {
    const pat = await t.patEverywhere();

    const meAt = async (org: string) => {
      const answer = await fetch(worker.url('/core/v1/auth/me'), {
        headers: { cookie: pat.cookie(), 'x-erxes-org': org },
      });

      return {
        status: answer.status,
        cookies: answer.headers.getSetCookie(),
        me: await answer.json(),
      };
    };

    expect(pat.cookie()).toMatch(/^erxes_session=[^;]+$/);
    // Both at once: each request is its own workspace's.
    expect(await Promise.all([meAt(t.ids.acme), meAt(t.ids.globex)])).toMatchObject([
      { status: 200, cookies: [], me: { user: { id: t.ids.patAcme } } },
      { status: 200, cookies: [], me: { user: { id: t.ids.patGlobex } } },
    ]);
    expect(await meAt(t.ids.initech)).toMatchObject({ status: 403 });
  });
});
