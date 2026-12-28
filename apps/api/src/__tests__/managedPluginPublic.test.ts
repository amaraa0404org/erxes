import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { useTestDatabase } from './db';
import {
  install,
  listed,
  MANIFEST,
  manifestWith,
  runs,
  useManagedPlugin,
} from './managedPlugin.fixture';
import { verifyEmail } from './people';
import { pluginApi } from './pluginApi';
import { SAM_INITECH } from './workspaces.fixture';

/** What anybody on the internet reaches of a plugin an extension keeps: nothing its owner didn't say yes to. */
describe('the public paths of an extension’s plugin', { timeout: 60_000 }, () => {
  useTestDatabase();

  const { t, developer, put } = useManagedPlugin();
  const ASKS = [...MANIFEST.scopes, 'public:answer'];
  let server: Awaited<ReturnType<typeof pluginApi>>;

  beforeAll(async () => {
    server = await pluginApi(t.server.url(''), 'visits');
  });

  afterAll(() => server.close());

  const versionOf = (version: string, part: Record<string, unknown> = {}) =>
    manifestWith({
      version,
      api: { url: server.url.replace('127.0.0.1', 'localhost') },
      scopes: ASKS,
      ...part,
    });

  /** What a caller gets, and whether the plugin heard of it. */
  const knock = async (orgId: string) => {
    const before = server.publicCalls.length;

    const { status } = await fetch(t.server.url(`/core/v1/plugins/visits/public/${orgId}/hook`), {
      method: 'POST',
      body: '{}',
    });

    return { status, heard: server.publicCalls.length - before };
  };

  const CLOSED = { status: 404, heard: 0 };
  const OPEN = { status: 200, heard: 1 };

  it('are there once the owner said yes to answering anybody', async () => {
    const { acme, accountId } = await developer();

    await put(accountId, versionOf('1'));
    expect(await listed(acme)).toMatchObject({ requestedScopes: ASKS });
    expect(await knock(t.ids.acme)).toEqual(CLOSED);

    await install(acme);
    expect(await listed(acme)).toMatchObject({ needsApproval: true });
    expect(await knock(t.ids.acme)).toEqual(CLOSED);

    await install(acme, ASKS);
    expect(await listed(acme)).toMatchObject({ needsApproval: false });
    expect(await knock(t.ids.acme)).toEqual(OPEN);
  });

  it('wait in a version that opens the first, while the one before goes on', async () => {
    const { acme, accountId } = await developer();
    const sam = t.server.browser();

    await verifyEmail(sam.api, SAM_INITECH.email);

    const initech = sam.inOrg(t.ids.initech);
    const first = versionOf('1', { scopes: MANIFEST.scopes, publicPaths: [] });
    const second = versionOf('2');

    await put(accountId, { ...first, released: { ...first, audience: 'all' } });
    await install(acme);
    await install(initech);
    await put(accountId, { ...second, released: { ...second, audience: 'all' } });

    // The developer's own workspace has the version at once, and still answers nobody.
    expect(await runs(acme)).toMatchObject({ version: '2' });
    expect(await knock(t.ids.acme)).toEqual(CLOSED);
    expect(await runs(initech)).toMatchObject({ version: '1' });
    expect(await listed(initech)).toMatchObject({ needsApproval: true, requestedScopes: ASKS });
    expect(await knock(t.ids.initech)).toEqual(CLOSED);

    await install(initech, ASKS);
    expect(await runs(initech)).toMatchObject({ version: '2' });
    expect(await knock(t.ids.initech)).toEqual(OPEN);

    // Another path is the same question.
    const third = versionOf('3', { publicPaths: ['/hook', '/other'] });

    await put(accountId, { ...third, released: { ...third, audience: 'all' } });
    expect(await listed(initech)).toMatchObject({ needsApproval: false });
    expect(await runs(initech)).toMatchObject({ version: '3' });
  });

  it('stay closed where its keeper didn’t ask, and nobody is asked about it', async () => {
    const { acme, accountId } = await developer();

    await put(accountId, versionOf('1', { scopes: MANIFEST.scopes }));
    await install(acme, ASKS);
    expect(await listed(acme)).toMatchObject({ needsApproval: false });
    expect(await knock(t.ids.acme)).toEqual(CLOSED);
  });
});
