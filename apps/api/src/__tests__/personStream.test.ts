import { authTokens, notifications, users } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vite-plus/test';
import { config } from '~/config';
import { useExtensions } from '~/extensions/extensions';
import { liveHub } from '~/modules/live/hub';
import { adminDb, useTestDatabase } from './db';
import { aMinuteLater, heard, openStream, startLive } from './liveStream';
import { NARA, notify as notifyMember, ownSignInAt } from './inbox.fixture';
import { signUp } from './people';
import { settle } from './settle';
import { useWorkspaces } from './workspaces.fixture';

const notify = (orgId: string, userId: string) => notifyMember(orgId, userId, 'News');

/** How many times the stream said this changed. */
const times = (stream: Awaited<ReturnType<typeof openStream>>, topic: string) =>
  heard(stream.events).filter((each) => each === topic).length;

/** Longer than signals wait to go out together. */
const quiet = () => new Promise((resolve) => setTimeout(resolve, 600));

describe('live updates for a person (/core/v1/personal/stream)', () => {
  useTestDatabase();

  const t = useWorkspaces();
  const registration = config.auth.registration;

  beforeAll(startLive);
  afterAll(() => liveHub().stop());

  beforeEach(() => {
    config.auth.registration = true;
  });
  afterEach(async () => {
    config.auth.registration = registration;
    useExtensions([]);
    vi.useRealTimers();
    await adminDb().delete(notifications);
    await adminDb().delete(authTokens);
    await adminDb().delete(users).where(eq(users.email, NARA.email));
  });

  const listen = async (browser: { cookie: () => string }) => {
    const stream = await openStream(t.server.url('/core/v1/personal/stream'), {
      cookie: browser.cookie(),
    });

    await stream.next('hello');

    return stream;
  };

  /** Pat, listening once what their sign-in itself changed is out of the way. */
  const patListens = async () => {
    const browser = await t.patEverywhere();

    await quiet();

    return listen(browser);
  };

  const nara = async () => {
    const browser = t.server.browser();

    await signUp(browser.api, NARA);

    return browser;
  };

  it('hears the inbox of every workspace of theirs, and nobody else’s', async () => {
    const pat = await patListens();

    await notify(t.ids.acme, t.ids.patAcme);
    await vi.waitFor(() => expect(times(pat, 'inbox')).toBe(1), 8000);
    await notify(t.ids.globex, t.ids.patGlobex);
    await vi.waitFor(() => expect(times(pat, 'inbox')).toBe(2), 8000);

    await notify(t.ids.globex, t.ids.globexOwner);
    await quiet();
    expect(times(pat, 'inbox')).toBe(2);

    // Nothing else of a workspace comes this way.
    expect(new Set(heard(pat.events))).toEqual(new Set(['inbox']));
    await pat.close();
  });

  it('needs a person’s session', async () => {
    const nobody = await openStream(t.server.url('/core/v1/personal/stream'), {});

    const member = await openStream(t.server.url('/core/v1/personal/stream'), {
      cookie: (await t.patAtAcme()).cookie(),
    });

    expect([nobody.status, member.status]).toEqual([401, 401]);
    await Promise.all([nobody.close(), member.close()]);
  });

  it('hears an invitation made, withdrawn and answered, and no one else does', async () => {
    const them = await nara();
    const theirs = await listen(them);
    const other = await patListens();
    const owner = await t.patAtAcme();

    const invite = async () => {
      const member = await owner.api.users.invite({ email: NARA.email.toUpperCase() });

      await settle();

      return member;
    };

    const { id } = await invite();

    await theirs.hears('invitations');

    const made = times(theirs, 'invitations');

    await owner.api.users.disable({ id });
    await vi.waitFor(() => expect(times(theirs, 'invitations')).toBeGreaterThan(made), 8000);

    await adminDb().delete(users).where(eq(users.id, id));
    await invite();

    const again = times(theirs, 'invitations');

    await them.api.personal.acceptInvitation({ organizationId: t.ids.acme });
    await vi.waitFor(() => expect(times(theirs, 'invitations')).toBeGreaterThan(again), 8000);
    await theirs.hears('workspaces');

    // The workspace they joined is heard from now on.
    const [joined] = await adminDb().select().from(users).where(eq(users.email, NARA.email));

    await notify(t.ids.acme, joined?.id ?? '');
    await theirs.hears('inbox');

    expect(heard(other.events)).toEqual([]);
    await Promise.all([theirs.close(), other.close()]);
  });

  it('goes silent when they lose a workspace', async () => {
    const pat = await listen(await t.patEverywhere());

    await adminDb().update(users).set({ status: 'disabled' }).where(eq(users.id, t.ids.patGlobex));
    await pat.hears('workspaces');
    await notify(t.ids.globex, t.ids.patGlobex);
    await quiet();
    expect(heard(pat.events)).not.toContain('inbox');

    await adminDb().update(users).set({ status: 'active' }).where(eq(users.id, t.ids.patGlobex));
    await pat.close();
  });

  it('checks every minute: a workspace that wants its own sign-in, and a session that ended', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });

    const browser = await t.patEverywhere();
    const pat = await listen(browser);

    useExtensions([ownSignInAt(() => t.ids.globex)]);
    await aMinuteLater();
    await pat.hears('workspaces');
    await notify(t.ids.globex, t.ids.patGlobex);
    await quiet();
    expect(heard(pat.events)).not.toContain('inbox');

    await browser.api.auth.signOut({});
    await aMinuteLater();
    expect(JSON.parse((await pat.next('bye')).data)).toEqual({ reason: 'session-ended' });
    await pat.close();
  });
});
