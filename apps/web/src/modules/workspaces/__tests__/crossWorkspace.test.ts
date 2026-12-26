import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

const HOME = {
  orgId: 'tuul',
  name: 'Tuul',
  role: 'Owner',
  userId: 'u-tuul',
  logoUrl: null,
  signIn: null,
};

const OTHER = {
  orgId: 'northwind',
  name: 'Northwind',
  role: 'Member',
  userId: 'u-nw',
  logoUrl: null,
  signIn: null,
};

/** The helpers and typed client as a page at `pathname` loads them, with fetch recorded. */
const pageAt = async (pathname: string) => {
  vi.resetModules();
  vi.stubGlobal('location', new URL(`https://erxes.example${pathname}`));

  const requests: Request[] = [];

  vi.stubGlobal(
    'fetch',
    vi.fn((request: Request) => {
      requests.push(request);

      return Promise.resolve(Response.json({ data: [] }));
    }),
  );

  const [cross, client, query] = await Promise.all([
    import('../crossWorkspace'),
    import('@erxes/core-contract/client'),
    import('@tanstack/react-query'),
  ]);

  // The client reads the page's origin when it calls, after the UI modules have loaded.
  vi.stubGlobal('window', { location: new URL(`https://erxes.example${pathname}`) });

  return { cross, client, QueryClient: query.QueryClient, requests };
};

const stateOf = (current: typeof HOME, organizations = [HOME, OTHER]) => ({
  personal: true,
  homeOrgId: HOME.orgId,
  organizations,
  current,
});

describe('the organisations the top bar reaches', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is none for one organisation, the switch off or no list, so the bar works as before', async () => {
    const { cross } = await pageAt('/o/tuul/');

    expect(cross.workspaceTargetsOf(null)).toBeNull();
    expect(cross.workspaceTargetsOf({ ...stateOf(HOME), personal: false })).toBeNull();
    expect(cross.workspaceTargetsOf(stateOf(HOME, [HOME]))).toBeNull();
  });

  it('reaches every organisation from Profile, none of them current, even zero or one', async () => {
    const { cross, client, requests } = await pageAt('/profile');

    const onProfile = (organizations: (typeof HOME)[]) =>
      cross.workspaceTargetsOf({ ...stateOf(HOME, organizations), current: null });

    expect(onProfile([])).toEqual([]);
    expect(onProfile([HOME])?.map(({ orgId, current }) => [orgId, current])).toEqual([
      ['tuul', false],
    ]);

    const targets = onProfile([HOME, OTHER]) ?? [];

    expect(targets.map(({ orgId, current }) => [orgId, current])).toEqual([
      ['tuul', false],
      ['northwind', false],
    ]);

    await targets[0]?.api.favorites.list.call({});

    expect(requests[0]?.headers.get(client.ORG_HEADER)).toBe('tuul');
    expect(
      cross.workspaceTargetsOf({ ...stateOf(HOME), current: null, personal: false }),
    ).toBeNull();
  });

  it('puts this tab’s organisation first and calls it through the page’s own client', async () => {
    const { cross, client } = await pageAt('/o/northwind/');
    const targets = cross.workspaceTargetsOf(stateOf(OTHER)) ?? [];

    expect(targets.map(({ orgId, current }) => [orgId, current])).toEqual([
      ['northwind', true],
      ['tuul', false],
    ]);
    expect(targets[0]?.api).toBe(client.orpc);
  });

  it('sends another organisation’s calls to this origin, naming it in X-Erxes-Org', async () => {
    const { cross, client, requests } = await pageAt('/o/tuul/');
    const [, other] = cross.workspaceTargetsOf(stateOf(HOME)) ?? [];

    await other?.api.favorites.list.call({});

    expect(new URL(requests[0]?.url ?? '').origin).toBe('https://erxes.example');
    expect(requests[0]?.headers.get(client.ORG_HEADER)).toBe('northwind');
    expect(other?.api.favorites.list.queryKey()[0]).toEqual([
      'workspace',
      'northwind',
      'u-nw',
      'favorites',
      'list',
    ]);
  });

  it('forgets cached answers of an organisation or member the session lost', async () => {
    const { cross, client, QueryClient } = await pageAt('/o/tuul/');
    const queries = new QueryClient();
    const [here, other] = cross.workspaceTargetsOf(stateOf(HOME)) ?? [];

    if (!here || !other) throw new Error('Expected two organisations');

    const relinked = client.workspaceOrpc('northwind', 'someone-else');
    const merged = cross.crossWorkspaceKey('inbox', [here, other]);

    queries.setQueryData(client.orpc.favorites.list.queryKey(), { data: [] });
    queries.setQueryData(other.api.favorites.list.queryKey(), { data: [] });
    queries.setQueryData(relinked.favorites.list.queryKey(), { data: [] });
    queries.setQueryData([merged, {}], { pages: [] });

    cross.forgetUnlistedWorkspaces(queries, stateOf(HOME));

    expect(queries.getQueryData(other.api.favorites.list.queryKey())).toEqual({ data: [] });
    expect(queries.getQueryData(relinked.favorites.list.queryKey())).toBeUndefined();
    expect(queries.getQueryData([merged, {}])).toEqual({ pages: [] });

    cross.forgetUnlistedWorkspaces(queries, stateOf(HOME, [HOME]));

    expect(queries.getQueryData(other.api.favorites.list.queryKey())).toBeUndefined();
    expect(queries.getQueryData([merged, {}])).toBeUndefined();
    // This tab's own answers stay: core still lets this page in.
    expect(queries.getQueryData(client.orpc.favorites.list.queryKey())).toEqual({ data: [] });
  });

  it('opens another organisation’s result under its own prefix, and nowhere else', async () => {
    const { cross } = await pageAt('/o/tuul/');
    const elsewhere = { orgId: 'northwind', current: false };

    expect(cross.targetHref({ orgId: 'tuul', current: true }, '/contacts')).toBe('/contacts');
    expect(cross.targetHref(elsewhere, '/contacts/customers/c1')).toBe(
      '/o/northwind/contacts/customers/c1',
    );
    expect(cross.targetHref(elsewhere, '//evil.example/x')).toBe('/o/northwind/');
    expect(cross.targetHref(elsewhere, 'https://evil.example/')).toBe('/o/northwind/');
    expect(cross.targetHref(elsewhere, '/o/tuul/contacts')).toBe('/o/northwind/');
  });

  it('shows the picked organisation, or all of them once it is gone', async () => {
    const { cross } = await pageAt('/o/tuul/');
    const targets = cross.workspaceTargetsOf(stateOf(HOME)) ?? [];

    expect(cross.targetsInScope(targets, 'northwind').map(({ orgId }) => orgId)).toEqual([
      'northwind',
    ]);
    expect(cross.targetsInScope(targets, 'unlinked')).toHaveLength(2);
    expect(cross.targetsInScope(targets, cross.ALL_WORKSPACES)).toHaveLength(2);
  });
});
