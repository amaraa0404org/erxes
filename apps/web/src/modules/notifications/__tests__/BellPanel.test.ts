// @vitest-environment happy-dom
import { createElement } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { NotificationsBell } from '../NotificationsBell';
import {
  core,
  inboxOf,
  invitationTo,
  mount,
  notification,
  prepare,
  press,
  reset,
} from './inboxHarness';

const about = (title: string, fields = {}) => notification(title, { title, kind: 'x', ...fields });
const day = (n: number) => `2026-01-0${n}T00:00:00.000Z`;

const LAKE = [
  about('Lake 5', { createdAt: day(5) }),
  about('Lake 4', { createdAt: day(4), priority: 'high' }),
  about('Lake 3', { createdAt: day(3), readAt: day(6) }),
  about('Lake 2', { createdAt: day(2), readAt: day(6) }),
];

const GOBI = [about('Gobi 6', { createdAt: day(6) })];

const several = () => {
  core.workspaces = [
    inboxOf('lake', 'Lake House', LAKE),
    inboxOf('gobi', 'Gobi Cashmere', GOBI),
    inboxOf('quiet', 'Quiet Co'),
  ];
};

const dialog = () => {
  const panel = document.querySelector('[role="dialog"]');

  if (!panel) throw new Error('The bell’s panel is closed');

  return panel;
};

/** The groups in order, and the notifications under each. */
const groups = () =>
  [...dialog().querySelectorAll('section')].map((group) => [
    group.getAttribute('aria-label'),
    [...group.querySelectorAll('article [data-open]')].map((row) => row.firstChild?.textContent),
  ]);

const rows = () =>
  [...dialog().querySelectorAll('article [data-open]')].map((row) => row.firstChild?.textContent);

const bell = () => document.querySelector('button[aria-label^="Notifications"]');

const open = async (personal = true) => {
  const shown = await mount(createElement(NotificationsBell), { personal });

  await press(bell()?.getAttribute('aria-label') ?? '');
  await vi.waitFor(() => expect(dialog().querySelector('[role="tab"]')).toBeTruthy());

  return shown;
};

const card = () => {
  const found = dialog().querySelector('[aria-label="Invitation to Northwind"]');

  if (!found) throw new Error('No invitation');

  return found;
};

beforeAll(prepare);

afterEach(reset);

describe('the bell of a person in several workspaces', () => {
  it('counts what is unread in all of them, and the invitations', async () => {
    several();
    core.invitations = [invitationTo('northwind', 'Northwind')];
    await open();

    expect(bell()?.getAttribute('aria-label')).toBe('Notifications, 4 unread');
  });

  it('groups them by workspace, the one with the newest first, a few of each', async () => {
    several();
    await open();

    await vi.waitFor(() =>
      expect(groups()).toEqual([
        ['Gobi Cashmere', ['Gobi 6']],
        ['Lake House', ['Lake 5', 'Lake 4', 'Lake 3']],
      ]),
    );

    await press('Show more');
    await vi.waitFor(() =>
      expect(groups()[1]).toEqual(['Lake House', ['Lake 5', 'Lake 4', 'Lake 3', 'Lake 2']]),
    );
  });

  it('shows one workspace alone once it is picked, and all again', async () => {
    several();
    await open();
    await press('Lake House, 2 unread');
    await vi.waitFor(() => expect(rows()).toEqual(['Lake 5', 'Lake 4', 'Lake 3', 'Lake 2']));
    expect(groups()).toEqual([]);

    await press('All');
    await vi.waitFor(() => expect(groups()).toHaveLength(2));
  });

  it('marks one workspace read, and leaves the others', async () => {
    several();
    await open();
    await vi.waitFor(() => expect(groups()).toHaveLength(2));
    await press('Mark Lake House read');

    expect(core.changes).toContainEqual({
      path: '/personal/notifications/read',
      body: { organizationId: 'lake', read: true },
    });
  });

  it('names no workspace when there is one, and says nothing more than that it is empty', async () => {
    core.workspaces = [inboxOf('quiet', 'Quiet Co')];
    await open();

    await vi.waitFor(() => expect(dialog().textContent).toContain('No notifications'));
    expect(dialog().textContent).not.toContain('Quiet Co');
  });
});

describe('the bell of a member without an account', () => {
  it('says who sent each, also when their role hides the team', async () => {
    core.workspaces = [inboxOf('lake', 'Lake House', [about('Moved to Won')])];
    await open(false);

    await vi.waitFor(() => expect(rows()).toEqual(['Moved to Won']));
    expect(dialog().querySelector('article')?.textContent).toContain('Batzorig');
  });
});

describe('an invitation in the bell', () => {
  beforeEach(() => {
    several();
    core.invitations = [invitationTo('northwind', 'Northwind')];
  });

  it('stands above the groups with the workspace, who invites and as what', async () => {
    await open();
    await vi.waitFor(() => expect(card().textContent).toContain('from Nomin'));
    expect(card().textContent).toContain('Member');

    const group = dialog().querySelector('section');

    expect(group && card().compareDocumentPosition(group)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('joins without leaving the page, says so and offers the way in', async () => {
    const { refresh } = await open();
    const address = window.location.href;

    await vi.waitFor(() => expect(card()).toBeTruthy());
    await press('Join', card());

    // The server holds it no more: the workspace is one of theirs now.
    core.invitations = [];
    core.workspaces = [...core.workspaces, inboxOf('northwind', 'Northwind')];
    await refresh();

    expect(core.changes).toEqual([
      { path: '/personal/invitations/accept', body: { organizationId: 'northwind' } },
    ]);
    expect(card().textContent).toContain('Joined');
    expect(card().querySelector('a')?.getAttribute('href')).toBe('/o/northwind/');
    expect(window.location.href).toBe(address);
  });

  it('declines on the second press, and can be kept before it', async () => {
    await open();
    await vi.waitFor(() => expect(card()).toBeTruthy());

    await press('Decline', card());
    await press('Cancel', card());
    expect(core.changes).toEqual([]);

    await press('Decline', card());
    await press('Decline the invitation to Northwind', card());
    expect(core.changes).toEqual([
      { path: '/personal/invitations/decline', body: { organizationId: 'northwind' } },
    ]);
  });
});
