// @vitest-environment happy-dom
import { createElement } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import en from '~/i18n/locales/en/settings.json';
import { automationOf, box, button, choices, EMPLOYEE, fill, pick, press } from './employee';
import { mount, setUpSettings, unmount } from './settingsHarness';
import { CATALOG, server, write } from './workflowServer';

vi.mock('@module-federation/enhanced/runtime', () => ({
  registerRemotes: () => undefined,
  loadRemote: async () => ({}),
}));

vi.mock('~/modules/auth/session', () => ({
  useCan: () => () => true,
  useSession: () => ({
    organization: { country: 'MN', currency: 'MNT', timezone: 'Asia/Ulaanbaatar' },
    user: { fullName: 'Saraa Bold' },
    permissions: [],
  }),
}));

const PICKED = '[aria-checked="true"]';
const WEEKLY = en.agents.workflows.tasks.weekly.goal;

const answer = async (request: Request) => {
  const { pathname } = new URL(request.url);

  if (request.method !== 'GET') return write(request, pathname);

  if (pathname === '/core/v1/automations/catalog') return Response.json(CATALOG);

  return Response.json({ data: pathname === '/core/v1/automations' ? server.automations : [] });
};

beforeAll(async () => {
  await setUpSettings();
  vi.stubGlobal('fetch', answer);
  await import('../agents/EmployeeWorkflows');
});

beforeEach(() => {
  Object.assign(server, { automations: [], sent: [], problems: [] });
});

afterEach(unmount);

const open = async (text: string) => {
  const { EmployeeWorkflows } = await import('../agents/EmployeeWorkflows');
  const { Toaster } = await import('erxes-ui');

  return mount('/', text, [
    createElement(EmployeeWorkflows, { key: 'page', agent: EMPLOYEE }),
    createElement(Toaster, { key: 'toasts' }),
  ]);
};

/** A workflow of each morning at seven that says this. */
const saying = (goal: string) => ({
  trigger: { kind: 'schedule', every: 'day', at: '07:00' },
  steps: [{ id: 'ai', type: 'ai', agentId: EMPLOYEE.userId, goal }],
  reentry: 'always',
});

describe("the form of an AI employee's workflow", () => {
  it('opens the form of a quick start with its task picked, and saves it with nothing typed', async () => {
    const page = await open('Weekly review');

    await press('Weekly reviewEvery Mon · 09:00');
    await vi.waitFor(() => expect(choices(PICKED)).toEqual(['Weekly review']));
    expect(box('Name')).toBeNull();
    expect(box('Custom task')).toBeNull();
    expect(server.sent).toEqual([]);

    await press('Save & turn on');
    await vi.waitFor(() => expect(document.body.textContent).toContain('Weekly review is on'));

    expect(server.sent).toEqual([
      [
        'POST /automations',
        {
          name: 'Weekly review',
          definition: {
            trigger: { kind: 'schedule', every: 'week', at: '09:00', weekdays: [1] },
            steps: [
              {
                id: 'ai',
                type: 'ai',
                agentId: 'user-9',
                goal: WEEKLY,
              },
            ],
            reentry: 'always',
          },
        },
      ],
      ['POST /automations/made-1/activate', expect.anything()],
    ]);
    await vi.waitFor(() => expect(page.textContent).toContain('Active'));
  });

  it('offers the tasks that fit how it starts, and a task brings its usual time', async () => {
    await open('Weekly review');
    await press('New workflow');
    await vi.waitFor(() => expect(choices(PICKED)).toEqual(["Use employee's brief"]));
    expect(choices()).toEqual([
      'Morning brief',
      'Weekly review',
      'Overdue check',
      "Use employee's brief",
      'Custom',
    ]);

    await press('Event');
    expect(choices()).toEqual([
      'Welcome & check fields',
      'Summarize & assign',
      'Notify team',
      "Use employee's brief",
      'Custom',
    ]);

    await press('Manual');
    expect(choices()).toEqual([
      'Customer summary',
      'Pipeline check',
      "Use employee's brief",
      'Custom',
    ]);

    await press('Schedule');
    await pick('Weekly review');
    await press('Save as draft');
    await vi.waitFor(() => expect(server.automations).toHaveLength(1));
    expect(server.automations[0]).toMatchObject({
      name: 'Weekly review',
      definition: { trigger: { every: 'week', weekdays: [1] } },
    });
  });

  it('opens a saved task as its choice, and any other words as their own', async () => {
    server.automations = [automationOf({ definition: saying('Count the orders') })];
    await open('Morning brief');
    await press('Edit');
    await vi.waitFor(() => expect(choices(PICKED)).toEqual(['Custom']));
    expect(box('Custom task')?.value).toBe('Count the orders');

    // The time they set stays.
    await pick('Weekly review');
    expect(box('Custom task')).toBeNull();
    await press('Save');
    await vi.waitFor(() => expect(server.sent).toHaveLength(1));
    expect(server.sent[0]?.[1]).toMatchObject({
      name: 'Morning brief',
      definition: { trigger: { every: 'day', at: '07:00' } },
    });

    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
    await press('Edit');
    await vi.waitFor(() => expect(choices(PICKED)).toEqual(['Weekly review']));
  });

  it('keeps the sheet open on what core refused, and the next try changes the same workflow', async () => {
    server.problems = ['Choose who does it'];
    await open('Weekly review');

    await press('New workflow');
    await vi.waitFor(() => expect(button('Rename')).toBeDefined());
    await pick('Custom');
    expect(button('Save & turn on')?.disabled).toBe(true);
    await fill(box('Custom task'), 'List overdue invoices');
    await press('Save & turn on');
    await vi.waitFor(() =>
      expect(document.querySelector('[role="alert"]')?.textContent).toBe('Choose who does it'),
    );

    server.problems = [];
    await press('Save & turn on');
    await vi.waitFor(() => expect(document.body.textContent).toContain('Desk · Daily is on'));

    expect(server.sent.map(([what]) => what)).toEqual([
      'POST /automations',
      'POST /automations/made-1/activate',
      'PATCH /automations/made-1',
      'POST /automations/made-1/activate',
    ]);
    expect(server.automations).toHaveLength(1);
    expect(server.automations[0]).toMatchObject({
      name: 'Desk · Daily',
      status: 'active',
      definition: { steps: [{ agentId: 'user-9', goal: 'List overdue invoices' }] },
    });
  });

  it('saves a draft without turning it on', async () => {
    await open('Weekly review');
    await press('New workflow');
    await vi.waitFor(() => expect(button('Rename')).toBeDefined());
    await press('Rename');
    expect(box('Name')?.value).toBe('Desk · Daily');
    await fill(box('Name'), 'Friday wrap-up');
    await press('Manual');
    await press('Save as draft');

    await vi.waitFor(() => expect(document.body.textContent).toContain('Draft'));
    expect(server.sent).toEqual([
      [
        'POST /automations',
        {
          name: 'Friday wrap-up',
          definition: {
            trigger: { kind: 'manual' },
            steps: [{ id: 'ai', type: 'ai', agentId: 'user-9', goal: '' }],
            reentry: 'always',
          },
        },
      ],
    ]);
  });
});
