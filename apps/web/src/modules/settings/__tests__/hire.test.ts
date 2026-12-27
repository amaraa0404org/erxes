// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { EMPLOYEE, field, fill, press } from './employee';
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

const server = { connected: true };

const answer = async (request: Request) => {
  const { pathname } = new URL(request.url);

  if (pathname === '/core/v1/assistant/providers')
    return Response.json({ data: server.connected ? [{ provider: 'openai' }] : [] });

  if (pathname === '/core/v1/roles')
    return Response.json({
      data: [
        { key: 'owner', name: 'Owner', permissions: ['*'] },
        { key: 'member', name: 'Member', permissions: ['contacts.view'] },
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
});

beforeEach(() => {
  hired.length = 0;
  server.connected = true;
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

/** Opens the choices of face, which start folded away. */
const openLook = async () => {
  await press('Look');
  await vi.waitFor(() => expect(chosen()).toHaveLength(3));
};

const pick = (role: string) =>
  act(async () =>
    [...document.querySelectorAll<HTMLElement>('[role="radio"]')]
      .find((each) => each.textContent === role)
      ?.click(),
  );

describe('hiring an AI employee', () => {
  it('hires who the member named, with its job and face, and opens its page', async () => {
    const page = await open();

    await fill(field('Its name'), 'Oyu');
    await fill(field('What it does'), 'Checks unpaid invoices.');
    await openLook();
    await press('Violet');
    await press('Hire Oyu');
    await vi.waitFor(() => expect(page.textContent).toBe('Its profile'));

    expect(window.location.pathname).toBe(`/ai-team/${EMPLOYEE.id}`);
    expect(hired[0]).not.toHaveProperty('access');
    expect(hired).toEqual([
      expect.objectContaining({
        role: 'member',
        name: 'Oyu',
        instructions: 'Checks unpaid invoices.',
        avatarBody: 'squircle',
        avatarColor: 'violet',
        avatarExpression: 'happy',
        inTeam: true,
      }),
    ]);
  });

  it('names what is blank when they try to hire, and hires nobody', async () => {
    const page = await open();

    await press('Hire');

    expect(page.textContent).toContain('Give it a name');
    expect(page.textContent).toContain('Write what it does');
    expect(hired).toEqual([]);

    await fill(field('What it does'), 'Checks unpaid invoices.');
    expect(page.textContent).not.toContain('Write what it does');
  });

  it('fills the form in from a role, and hires with the job as edited', async () => {
    const page = await open();

    await pick('Support');
    expect(field('Its name')?.value).toBe('Mia');
    expect(field('What it does')?.value).toContain('Help customers fast');

    await fill(field('What it does'), 'Answer refunds only.');
    await press('Hire Mia');
    await vi.waitFor(() => expect(page.textContent).toBe('Its profile'));

    expect(hired).toEqual([
      expect.objectContaining({
        name: 'Mia',
        instructions: 'Answer refunds only.',
        avatarColor: 'teal',
      }),
    ]);
  });

  it('asks before a role replaces a job they wrote, and keeps the name they gave', async () => {
    await open();
    await fill(field('Its name'), 'Oyu');
    await fill(field('What it does'), 'Checks unpaid invoices.');
    await pick('Sales');

    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('Replace the job you wrote?'),
    );
    expect(field('What it does')?.value).toBe('Checks unpaid invoices.');

    await press('Replace');
    await vi.waitFor(() => expect(field('What it does')?.value).toContain('Follow up on leads'));
    expect(field('Its name')?.value).toBe('Oyu');

    // One role after another asks nothing: they wrote none of it.
    await pick('Analyst');
    expect(field('What it does')?.value).toContain('Turn our records into numbers');
  });

  it('asks for an AI provider when none is connected', async () => {
    server.connected = false;

    const page = await open();

    await vi.waitFor(() => expect(page.querySelector('a[href*="/settings/"]')).not.toBeNull());
  });

  it('shuffles the face into another one', async () => {
    await open();
    await openLook();

    const before = chosen();

    await press('Shuffle');

    expect(chosen()).toHaveLength(3);
    expect(chosen().filter((label) => before.includes(label))).toEqual([]);
  });
});
