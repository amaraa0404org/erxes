import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

/** The typed client as a page at `pathname` loads it, with fetch recorded. */
const clientAt = async (pathname: string) => {
  vi.resetModules();
  vi.stubGlobal('location', new URL(`https://erxes.example${pathname}`));
  vi.stubGlobal('window', { location: new URL(`https://erxes.example${pathname}`) });

  const requests: Request[] = [];
  const workspaces = { enabled: true, scoped: true, homeOrgId: 'home', organizations: [] };

  vi.stubGlobal(
    'fetch',
    vi.fn((request: Request) => {
      requests.push(request);

      return Promise.resolve(Response.json(workspaces));
    }),
  );

  return { client: await import('@erxes/core-contract/client'), requests };
};

describe('organisation scope of a page', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('names the page’s organisation on every core call', async () => {
    const { client, requests } = await clientAt('/o/org%20b/settings/billing');

    expect(client.workspaceOrgId).toBe('org b');

    await client.orpc.workspaces.list.call({});

    expect(requests).toHaveLength(1);
    expect(new URL(requests[0]?.url ?? '').pathname).toBe('/core/v1/workspaces');
    expect(requests[0]?.headers.get(client.ORG_HEADER)).toBe('org b');
  });

  it('sends no organisation from an unscoped page, so the session’s own answers', async () => {
    const { client, requests } = await clientAt('/settings/billing');

    expect(client.workspaceOrgId).toBeNull();

    await client.orpc.workspaces.list.call({});

    expect(requests[0]?.headers.has(client.ORG_HEADER)).toBe(false);
  });

  it('says that the person is in the page, only while they are', async () => {
    const { client, requests } = await clientAt('/o/org-a/');
    const page = { visibilityState: 'visible', hasFocus: () => true };

    for (const seen of [page, { ...page, hasFocus: () => false }, undefined]) {
      vi.stubGlobal('document', seen);
      await client.orpc.workspaces.list.call({});
    }

    expect(requests.map(({ headers }) => headers.get('x-erxes-front'))).toEqual(['1', null, null]);
  });

  it('adds the organisation to core addresses the browser opens itself', async () => {
    const { client } = await clientAt('/o/org-a/');

    expect(client.scopeCoreAddress('/core/v1/files/f1/download')).toBe(
      '/core/v1/files/f1/download?erxesOrg=org-a',
    );
    expect(client.scopeCoreAddress('/core/v1/audit/export?format=csv#top')).toBe(
      '/core/v1/audit/export?format=csv&erxesOrg=org-a#top',
    );
    // An address that names one already, and anything outside core, pass as they are.
    expect(client.scopeCoreAddress('/core/v1/stream?erxesOrg=org-b')).toBe(
      '/core/v1/stream?erxesOrg=org-b',
    );
    expect(client.scopeCoreAddress('https://cdn.example.com/a.png')).toBe(
      'https://cdn.example.com/a.png',
    );
  });

  it('reads the organisation only from an `/o/<orgId>/` prefix', async () => {
    const { client } = await clientAt('/');

    expect(client.orgOfPath('/o/abc')).toBe('abc');
    expect(client.orgOfPath('/o/abc/contacts/customers')).toBe('abc');
    expect(client.orgOfPath('/objects/o/abc')).toBeNull();
    expect(client.orgOfPath('/o/')).toBeNull();
    expect(client.orgOfPath('/o/%E0%A4%A/')).toBeNull();
    expect(client.orgBasePath('a/b')).toBe('/o/a%2Fb');
  });
});
