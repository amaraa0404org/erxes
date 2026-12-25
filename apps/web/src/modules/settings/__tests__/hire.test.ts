// @vitest-environment happy-dom
import { createElement } from 'react';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { button, EMPLOYEE, fill, press } from './employee';
import { mount, setUpSettings, unmount } from './settingsHarness';

vi.mock('@module-federation/enhanced/runtime', () => ({
  registerRemotes: () => undefined,
  loadRemote: async () => ({}),
}));

vi.mock('~/modules/auth/session', () => ({
  useCan: () => () => true,
  useSession: () => ({
    organization: { country: 'MN', currency: 'MNT' },
    user: { role: 'owner' },
    permissions: [],
  }),
}));

const hired: unknown[] = [];

const answer = async (request: Request) => {
  const { pathname } = new URL(request.url);

  if (pathname === '/core/v1/roles')
    return Response.json({
      data: [
        { key: 'owner', name: 'Owner', permissions: ['*'], grantablePermissions: ['*'] },
        { key: 'member', name: 'Member', permissions: ['contacts.view'], grantablePermissions: [] },
      ],
    });

  if (pathname === '/core/v1/agents' && request.method === 'POST') {
    hired.push(await request.json());

    return Response.json(EMPLOYEE);
  }

  return Response.json({ data: [] });
};

beforeAll(async () => {
  await setUpSettings();
  vi.stubGlobal('fetch', answer);
  await import('../agents/NewAgentPage');
}, 30_000);

beforeEach(() => {
  hired.length = 0;
});

afterEach(unmount);

const open = async () => {
  const { i18n } = await import('~/i18n');
  const { NewAgentPage } = await import('../agents/NewAgentPage');

  await i18n.loadNamespaces('assistant');

  return mount(
    '/ai-team/new',
    'Member',
    createElement(
      Routes,
      null,
      createElement(Route, { path: '/ai-team/new', element: createElement(NewAgentPage) }),
      createElement(Route, {
        path: '/ai-team/:id',
        element: createElement('p', null, 'Its profile'),
      }),
    ),
  );
};

/** The labels of the face's chosen shape, color and expression. */
const chosen = () =>
  [...document.querySelectorAll('[aria-pressed="true"]')].map((each) =>
    each.getAttribute('aria-label'),
  );

describe('hiring an AI employee', () => {
  it('hires who the member named, with the face they made, and opens its page', async () => {
    const page = await open();

    expect(button('Hire')?.disabled).toBe(true);
    await fill(page.querySelector('input'), 'Oyu');
    await press('Violet');
    await press('Hire Oyu');
    await vi.waitFor(() => expect(page.textContent).toBe('Its profile'));

    expect(window.location.pathname).toBe(`/ai-team/${EMPLOYEE.id}`);
    expect(hired[0]).not.toHaveProperty('access');
    expect(hired).toEqual([
      expect.objectContaining({
        role: 'member',
        name: 'Oyu',
        avatarBody: 'squircle',
        avatarColor: 'violet',
        avatarExpression: 'happy',
        inTeam: true,
      }),
    ]);
  });

  it('shuffles the face into another one', async () => {
    await open();

    const before = chosen();

    await press('Shuffle');

    expect(chosen()).toHaveLength(3);
    expect(chosen().filter((label) => before.includes(label))).toEqual([]);
  });
});
