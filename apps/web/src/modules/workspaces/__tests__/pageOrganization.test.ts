import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

/** The helpers as a page at `pathname` loads them. */
const pageAt = async (pathname: string) => {
  vi.resetModules();
  vi.stubGlobal('location', new URL(`https://erxes.example${pathname}`));

  return import('../workspaces');
};

describe('the organisation a signed-out page names', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is the permanent id under /o/<orgId>/', async () => {
    const { pageOrganization } = await pageAt('/o/org%20b/forgot-password');

    expect(pageOrganization()).toEqual({ organizationId: 'org b' });
  });

  it('is none on an unscoped page, so core finds it as before', async () => {
    const { pageOrganization } = await pageAt('/forgot-password');

    expect(pageOrganization()).toEqual({});
  });
});
