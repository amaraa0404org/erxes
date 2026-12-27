// @vitest-environment happy-dom
import { createElement } from 'react';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { button, choices, EMPLOYEE, field, fill, pick, press } from './employee';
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

const PICKED = '[aria-checked="true"]';

describe('hiring an AI employee', () => {
  it('hires who the member named, with its job and face, and opens its page', async () => {
    const page = await open();

    await pick('Custom');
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

  it('hires in one press, with nothing typed', async () => {
    const page = await open();

    expect(page.querySelector('textarea')).toBeNull();
    await press('Hire Ava');
    await vi.waitFor(() => expect(page.textContent).toBe('Its profile'));

    expect(hired).toEqual([
      expect.objectContaining({
        name: 'Ava',
        avatarColor: 'orange',
        instructions: `Follow up on leads so that none goes quiet.

- List the leads nobody contacted in the last 3 days, each with its next step.
- Before a meeting, sum up the customer: company, past deals, open questions.
- Draft a follow-up message for each lead that needs one.
- Never promise a discount, a price or a delivery date.
- Write briefly: a few short sentences at most.
- Draft messages and changes, and ask a person before you send or save them.`,
      }),
    ]);
  });

  it('writes the brief from the duties, style, approval and rule they picked', async () => {
    const page = await open();

    await pick('Support');
    await pick('Sort incoming requests');
    await pick('Check customer history');
    await pick('Hand off refunds & legal');
    await pick('Tag urgent cases');
    await pick('Formal');
    await pick('Handle routine');
    await press('Add custom rule');
    await fill(field('Custom rule'), ' Never write after 18:00. ');
    await press('Hire Mia');
    await vi.waitFor(() => expect(page.textContent).toBe('Its profile'));

    expect(hired).toEqual([
      expect.objectContaining({
        name: 'Mia',
        avatarColor: 'teal',
        instructions: `Help customers fast and hand over the hard cases well.

- Draft an answer in the customer’s language.
- Tag a request as urgent when the customer cannot work or money is at risk.
- Write formally and politely.
- Do routine work without asking. Ask a person first about money, promises, deleting and anything unusual.

Never write after 18:00.`,
      }),
    ]);
  });

  it('drops the rule of their own when they close it', async () => {
    await open();
    await press('Add custom rule');
    await fill(field('Custom rule'), 'Never write after 18:00.');
    await press('Remove rule');
    expect(document.querySelector('textarea')).toBeNull();
    await press('Hire Ava');
    await vi.waitFor(() => expect(hired).toHaveLength(1));

    expect(JSON.stringify(hired)).not.toContain('18:00');
  });

  it('hires nobody with no duty, no job or no name', async () => {
    const page = await open();

    for (const duty of choices(`[role="checkbox"]${PICKED}`)) await pick(duty);

    expect(page.textContent).toContain('Pick at least one');
    expect(button('Hire Ava')?.disabled).toBe(true);

    await pick('Custom');
    expect(button('Hire Sam')?.disabled).toBe(true);

    await fill(field('What it does'), 'Checks unpaid invoices.');
    await fill(field('Its name'), '');
    await press('Hire');
    expect(page.textContent).toContain('Give it a name');
    expect(hired).toEqual([]);
  });

  it('keeps the name they gave, and what they picked in each role', async () => {
    await open();
    await fill(field('Its name'), 'Oyu');
    await pick('Weekly pipeline summary');
    await pick('Custom');
    await fill(field('What it does'), 'Checks unpaid invoices.');
    await pick('Sales');

    expect(field('Its name')?.value).toBe('Oyu');
    expect(choices(PICKED)).toContain('Weekly pipeline summary');

    await pick('Custom');
    expect(field('What it does')?.value).toBe('Checks unpaid invoices.');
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
