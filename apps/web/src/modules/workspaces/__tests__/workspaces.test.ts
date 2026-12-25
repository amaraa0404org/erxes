import { describe, expect, it } from 'vite-plus/test';
import { paths } from '~/lib/paths';
import { switchTarget, workspaceAddress, workspaceInitials } from '../workspaces';

describe('switching organisation', () => {
  it('keeps Plan & billing and opens the home page from anywhere else', () => {
    expect(switchTarget(paths.settings.billing)).toBe(paths.settings.billing);
    expect(switchTarget(`${paths.settings.billing}?tab=invoices`)).toBe(paths.settings.billing);
    // A record id means nothing in another organisation.
    expect(switchTarget(paths.contacts.customer('c1'))).toBe(paths.home);
    expect(switchTarget(paths.settings.general)).toBe(paths.home);
  });

  it('opens an organisation’s page under its own prefix', () => {
    expect(workspaceAddress('org-a')).toBe('/o/org-a/');
    expect(workspaceAddress('org-a', '/settings/billing?x=1#y')).toBe(
      '/o/org-a/settings/billing?x=1#y',
    );
  });

  it('never carries a link off the app or into another organisation', () => {
    expect(workspaceAddress('org-a', '//evil.example/x')).toBe('/o/org-a/');
    expect(workspaceAddress('org-a', 'https://evil.example/')).toBe('/o/org-a/');
    expect(workspaceAddress('org-a', '/o/org-b/contacts')).toBe('/o/org-a/');
  });

  it('badges an organisation with up to two initials', () => {
    expect(workspaceInitials('Tuul Coffee Roasters')).toBe('TC');
    expect(workspaceInitials('northwind')).toBe('N');
    expect(workspaceInitials('  ')).toBe('?');
  });
});
