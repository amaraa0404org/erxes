// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

/** The helpers as a page at `pathname` loads them. */
const pageAt = async (pathname: string) => {
  vi.resetModules();
  window.history.replaceState(null, '', pathname);

  return import('../workspaces');
};

describe('the organisation a signed-out page names', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('is the permanent id of the page under /o/<orgId>/ they were going to', async () => {
    const { pageOrganization } = await pageAt('/sign-in?next=%2Fo%2Forg%2520b%2Fcontacts');

    expect(pageOrganization()).toEqual({ organizationId: 'org b' });
  });

  it('is the page’s own under /o/<orgId>/, and the one an address of core names', async () => {
    const own = await pageAt('/o/gobi/contacts');

    expect(own.pageOrganization()).toEqual({ organizationId: 'gobi' });

    const core = await pageAt('/sign-in?next=%2Fcore%2Foauth%2Fauthorize%3FerxesOrg%3Dlake');

    expect(core.pageOrganization()).toEqual({ organizationId: 'lake' });
  });

  it('is none on the way to an unscoped page, so core finds it', async () => {
    const { pageOrganization } = await pageAt('/sign-in?next=%2Fcontacts');

    expect(pageOrganization()).toEqual({});
  });
});
