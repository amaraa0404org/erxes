// @vitest-environment happy-dom
import { createElement } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vite-plus/test';
import {
  core,
  inboxOf,
  invitationTo,
  mount,
  openStreams,
  prepare,
  reset,
  signal,
} from '~/modules/notifications/__tests__/inboxHarness';
import { PERSON } from '~/modules/personal/__tests__/person';
import { FirstWorkspacePage } from '../FirstWorkspacePage';
import { WorkspaceGate } from '../WorkspaceGate';

const PERSON_STREAM = '/core/v1/personal/stream';

const invitations = () =>
  [...document.querySelectorAll('article')].map((card) => card.getAttribute('aria-label'));

const workspaces = () =>
  [...document.querySelectorAll('a[href^="/o/"] .font-medium')].map((name) => name.textContent);

beforeAll(prepare);

afterEach(reset);

describe('pages outside every workspace, left open', () => {
  it('Welcome shows an invitation as it comes, and drops it once withdrawn or answered', async () => {
    await mount(createElement(FirstWorkspacePage, { person: PERSON }), { personal: true });
    expect(openStreams()).toEqual([PERSON_STREAM]);
    expect(invitations()).toEqual([]);

    core.invitations = [invitationTo('northwind', 'Northwind')];
    await signal('invitations');
    expect(invitations()).toEqual(['Invitation to Northwind']);

    core.invitations = [];
    await signal('invitations');
    expect(invitations()).toEqual([]);
  });

  it('Your workspaces, not Welcome, when their only one was deleted', async () => {
    const owned = {
      timezone: 'Asia/Ulaanbaatar',
      deletedAt: '2026-12-27T08:00:00.000Z',
      purgeAt: '2027-01-26T08:00:00.000Z',
      deletedBy: 'Nara',
      restorable: true,
      reason: null,
      signIn: null,
    };

    const person = {
      ...PERSON,
      deleted: [{ orgId: 'lake', name: 'Lake House', logoUrl: null, owned }],
    };

    await mount(createElement(FirstWorkspacePage, { person }), { personal: true });

    expect(document.querySelector('h1')?.textContent).toBe('Your workspaces');
    // Making another is there too, but isn't what they came for.
    expect(document.querySelector('form')).toBeNull();
  });

  it('says that the only workspace somebody worked in was deleted', async () => {
    const deleted = [{ orgId: 'lake', name: 'Lake House', logoUrl: null, owned: null }];

    await mount(createElement(FirstWorkspacePage, { person: { ...PERSON, deleted } }), {
      personal: true,
    });

    expect(document.querySelector('h1')?.textContent).toBe('Lake House was deleted');
    expect(document.body.textContent).not.toContain('Restore');
    // One of their own is a press away.
    expect(document.body.textContent).toContain('Create a workspace');
    expect(document.querySelector('form')).toBeNull();
  });

  it('the chooser lists a workspace once they are in it', async () => {
    core.workspaces = [inboxOf('lake', 'Lake House'), inboxOf('gobi', 'Gobi Cashmere')];
    await mount(createElement(WorkspaceGate, null, null), { personal: true, at: '/contacts' });
    expect(openStreams()).toEqual([PERSON_STREAM]);
    expect(workspaces()).toEqual(['Lake House', 'Gobi Cashmere']);

    core.workspaces = [...core.workspaces, inboxOf('quiet', 'Quiet Co')];
    await signal('workspaces');
    expect(workspaces()).toEqual(['Lake House', 'Gobi Cashmere', 'Quiet Co']);
  });
});
