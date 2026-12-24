import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

/** The helpers as a page at `pathname` loads them. */
const pageAt = async (pathname: string) => {
  vi.resetModules();
  vi.stubGlobal('location', new URL(`https://erxes.example${pathname}`));

  return import('../workspaces');
};

describe('a plain link on a page', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('stays in the tab’s organisation under /o/<orgId>/', async () => {
    const { linkHref } = await pageAt('/o/org-a/assistant');

    expect(linkHref('/contacts/customers?id=c1')).toBe('/o/org-a/contacts/customers?id=c1');
    expect(linkHref('/core/v1/files/f1/download')).toBe(
      '/core/v1/files/f1/download?erxesOrg=org-a',
    );
    expect(linkHref('https://erxes.io/docs')).toBe('https://erxes.io/docs');
    expect(linkHref('//evil.example/x')).toBe('//evil.example/x');
  });

  it('passes as it is on an unscoped page', async () => {
    const { linkHref } = await pageAt('/assistant');

    expect(linkHref('/contacts/customers')).toBe('/contacts/customers');
    expect(linkHref('/core/v1/files/f1/download')).toBe('/core/v1/files/f1/download');
  });
});
