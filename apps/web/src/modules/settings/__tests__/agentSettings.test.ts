// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { open, resetServer, server, setUpAgentPage } from './agentPageServer';
import { button, EMPLOYEE, field, fill, press } from './employee';
import { unmount } from './settingsHarness';

vi.mock('@module-federation/enhanced/runtime', () => ({
  registerRemotes: () => undefined,
  loadRemote: async () => ({}),
}));

vi.mock('~/modules/auth/session', () => ({
  useCan: () => () => true,
  useSession: () => ({
    organization: { country: 'MN', currency: 'MNT' },
    user: { id: 'user-1', fullName: 'Saraa Bold' },
    permissions: [],
  }),
}));

beforeAll(setUpAgentPage);

beforeEach(resetServer);

afterEach(unmount);

describe('a manager who changes an AI employee', () => {
  const SETUP = '/ai-team/agent-1?tab=setup';

  it('pauses it and lets it work again', async () => {
    const page = await open('/ai-team/agent-1', EMPLOYEE.instructions);

    await press('Pause');
    await vi.waitFor(() => expect(page.textContent).toContain('Desk is paused'));
    expect(page.querySelector('header')?.textContent).toContain('Paused');
    expect(button('Pause')).toBeUndefined();

    await press('Resume');
    await vi.waitFor(() => expect(button('Pause')).toBeDefined());
    expect(page.textContent).not.toContain('Desk is paused');
    expect(server.saved).toEqual([{ paused: true }, { paused: false }]);
  });

  it('saves only what they changed', async () => {
    await open(SETUP, 'Brief it');
    expect(button('Save')?.disabled).toBe(true);

    await fill(field('Its name'), 'Front desk');
    expect(document.body.textContent).toContain('Unsaved changes');
    await press('Save');
    await vi.waitFor(() => expect(server.saved).toEqual([{ name: 'Front desk' }]));
    await vi.waitFor(() => expect(document.body.textContent).not.toContain('Unsaved changes'));
  });

  it('puts back what was saved', async () => {
    await open(SETUP, 'Brief it');
    await fill(field('Its name'), 'Front desk');
    await press('Discard');

    expect(field('Its name')?.value).toBe('Desk');
    expect(button('Discard')).toBeUndefined();
    expect(server.saved).toEqual([]);
  });

  it('keeps what they typed while the employee is read again', async () => {
    await open(SETUP, 'Brief it');
    await fill(field('What it does'), 'Checks every invoice.');
    await press('Pause');
    await vi.waitFor(() => expect(button('Resume')).toBeDefined());

    expect(field('What it does')?.value).toBe('Checks every invoice.');
    expect(button('Save')?.disabled).toBe(false);
  });

  it('asks before another tab drops their changes', async () => {
    await open(SETUP, 'Brief it');
    await fill(field('Its name'), 'Front desk');
    await press('Files');
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('Discard your unsaved changes?'),
    );
    expect(window.location.search).toBe('?tab=setup');

    await act(async () =>
      [...document.querySelectorAll<HTMLElement>('[role="alertdialog"] button')]
        .find((each) => each.textContent === 'Discard')
        ?.click(),
    );
    await vi.waitFor(() => expect(window.location.search).toBe('?tab=files'));
  });
});

describe('a customer agent someone tries', () => {
  it('stops writing on the server too, and says nothing went wrong', async () => {
    server.agent = { ...EMPLOYEE, inTeam: false, userId: null };

    const page = await open('/ai-team/agent-1', 'What do you offer?');

    await press('What do you offer?');
    await vi.waitFor(() => expect(button('Stop')).toBeDefined());
    await press('Stop');
    await vi.waitFor(() => expect(server.stopped).toBe(1));
    await vi.waitFor(() => expect(button('Stop')).toBeUndefined());
    expect(page.textContent).not.toContain('Try again');
  });
});
