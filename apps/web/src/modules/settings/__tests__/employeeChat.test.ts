// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { open, resetServer, server, setUpAgentPage } from './agentPageServer';
import { button, EMPLOYEE, press } from './employee';
import { unmount } from './settingsHarness';

/** Whether the signed-in member manages AI employees; everyone here may chat. */
const member = { manages: false };

vi.mock('@module-federation/enhanced/runtime', () => ({
  registerRemotes: () => undefined,
  loadRemote: async () => ({}),
}));

vi.mock('~/modules/auth/session', () => ({
  useCan: () => (action: string) => action !== 'assistant.manage' || member.manages,
  useSession: () => ({
    organization: { country: 'MN', currency: 'MNT' },
    user: { id: 'user-1', fullName: 'Saraa Bold' },
    permissions: [],
  }),
}));

beforeAll(setUpAgentPage);

beforeEach(() => {
  member.manages = false;
  resetServer();
});

afterEach(unmount);

/** Whether the menu of a chat Olivia started offers to delete it. */
const deletable = async () => {
  await open('/ai-team/agent-1?tab=about', 'Shared sessions');
  await press('Shared sessions');
  await vi.waitFor(() => expect(button('Conversation actions')).toBeDefined());
  await press('Conversation actions');

  return vi.waitFor(() => {
    const items = [...document.querySelectorAll('[role="menuitem"]')];

    expect(items.length).toBeGreaterThan(0);

    return items.some((item) => item.textContent === 'Delete');
  });
};

/** The button with everyone's faces, which shows their initials before its name. */
const pressFaces = () =>
  act(async () =>
    [...document.querySelectorAll('button')]
      .find((each) => each.textContent?.includes('Who chatted: 2 people'))
      ?.click(),
  );

describe("an AI employee's profile and past sessions", () => {
  it('opens a DM using the employee member id without starting an Assistant session', async () => {
    const page = await open('/ai-team/agent-1', EMPLOYEE.instructions);

    expect(page.querySelector('[role="log"] h2')?.textContent).toBe('Desk');
    expect(server.direct).toEqual([{ userIds: [EMPLOYEE.userId] }]);
    expect(server.sent).toEqual([]);
    expect(server.lists).toEqual([]);
    expect(page.textContent).toContain('Checks unpaid invoices each morning.');
    expect(page.querySelector('textarea')?.getAttribute('aria-label')).toBe('Message Desk');
    expect(button('Chat')?.getAttribute('aria-selected')).toBe('true');
    expect(button('New chat')).toBeUndefined();
    expect(page.querySelector('[aria-label^="Model:"]')).toBeNull();
    expect(button('Change its look')).toBeUndefined();
    expect(button('Settings')).toBeUndefined();
  });

  it('warns when replies are disabled while keeping the DM available', async () => {
    server.replies = false;
    const page = await open('/ai-team/agent-1', 'Replies from this employee are turned off');
    await vi.waitFor(() =>
      expect(page.querySelector('textarea')?.placeholder).toBe('Message Desk'),
    );
    expect(server.direct).toEqual([{ userIds: [EMPLOYEE.userId] }]);
  });

  it('keeps customer trials separate from team messages', async () => {
    member.manages = true;
    server.agent = { ...EMPLOYEE, inTeam: false, userId: null };
    await open('/ai-team/agent-1', 'It answers as a visitor would see it');
    expect(button('New chat')).toBeDefined();
    expect(server.direct).toEqual([]);
  });

  it('opens existing file links directly in Files without requiring management access', async () => {
    const page = await open('/ai-team/agent-1?tab=files', 'No files yet');

    expect(page.querySelector('[aria-label="Desk\'s files"]')).not.toBeNull();
    expect(button('Side panel')).toBeUndefined();
    const selected = page.querySelectorAll('[role="tab"][aria-selected="true"]');

    expect([...selected].map((tab) => tab.textContent)).toEqual(['Files', 'Files']);
    expect(server.direct).toEqual([]);
    await press('Chat');
    await vi.waitFor(() => expect(page.textContent).toContain(EMPLOYEE.instructions));
  });

  it('attaches files but selects no part of a page, as none shows beside it', async () => {
    await open('/ai-team/agent-1?thread=t1', 'Numbers 4, 8 and 15');

    expect(button('Attach files')).toBeDefined();
    expect(button('Select part of the page')).toBeUndefined();
  });

  it('keeps new work in team chat and opens an existing session in the assistant', async () => {
    const page = await open('/ai-team/agent-1?tab=about', 'Shared sessions');
    await press('Shared sessions');
    await vi.waitFor(() =>
      expect(page.querySelector('a[href="/assistant?thread=t1"]')).not.toBeNull(),
    );
    expect(button('Run your job now')).toBeUndefined();
    expect(button('New chat')).toBeUndefined();
    await act(async () =>
      page.querySelector<HTMLAnchorElement>('a[href="/assistant?thread=t1"]')?.click(),
    );
    await vi.waitFor(() => expect(page.textContent).toContain('Three are unpaid'));
    expect(window.location.pathname).toBe('/assistant');
    expect(window.location.search).toBe('?thread=t1');
    expect(server.sent).toEqual([]);
  });

  it('lists only the chats with this employee, each opening in the assistant', async () => {
    await open('/ai-team/agent-1?tab=about', EMPLOYEE.instructions);
    await press('Shared sessions');

    await vi.waitFor(() =>
      expect(document.querySelector('a[href="/assistant?thread=t1"]')).not.toBeNull(),
    );
    expect(server.lists.map((query) => query.get('actsAs'))).toEqual(['user-9']);

    // Chats of one name are told apart by when they were: the time, after the day unless today.
    const times = [...document.querySelectorAll('time')];

    expect(times.map((time) => time.textContent)).toEqual([
      expect.stringMatching(/^\d{1,2}:\d{2} [AP]M$/),
      expect.stringMatching(/^Dec 19, \d{1,2}:\d{2} [AP]M$/),
    ]);
  });

  it('says who wrote each message, and names the employee over its answers', async () => {
    const page = await open('/ai-team/agent-1?thread=t1', 'Numbers 4, 8 and 15');
    const transcript = [...page.querySelectorAll('ol')].at(-1);
    const turns = [...(transcript?.children ?? [])].map((turn) => turn.textContent);

    // The last row is for what the employee does now, which is nothing.
    expect(turns.slice(0, -1)).toEqual([
      expect.stringMatching(/Olivia Owner.*Go$/),
      expect.stringMatching(/^Desk.*Three are unpaid/),
      expect.stringMatching(/Saraa Bold.*You.*Which ones\?$/),
      expect.stringMatching(/^Desk.*Numbers 4, 8 and 15/),
    ]);
  });

  it('lists who chatted, with how much each wrote', async () => {
    await open('/ai-team/agent-1?thread=t1', '2 people');
    await pressFaces();

    const list = await vi.waitFor(() => {
      const rows = document.querySelectorAll('[role="dialog"] li');

      expect(rows).toHaveLength(3);

      return [...rows].map((row) => row.textContent);
    });

    expect(list).toEqual([
      'DeskAI employee',
      expect.stringMatching(/Olivia Owner.*olivia@acme\.mn2 messages/),
      expect.stringMatching(/Saraa BoldYou.*saraa@acme\.mn1 message/),
    ]);
  });

  it('offers to delete a chat only to who started it and to managers', async () => {
    await expect(deletable()).resolves.toBe(false);
    unmount();
    member.manages = true;
    await expect(deletable()).resolves.toBe(true);
  });

  it("leaves a chat that is not this employee's to the assistant's page", async () => {
    await open('/ai-team/agent-1?thread=mine', 'Unpaid invoices');

    expect(`${window.location.pathname}${window.location.search}`).toBe('/assistant?thread=mine');
  });

  it('asks for an AI provider when the employee has none to run on', async () => {
    server.agent = { ...EMPLOYEE, runsOn: null };

    const page = await open('/ai-team/agent-1', 'Ask an admin to connect an AI provider');

    await vi.waitFor(() =>
      expect(page.querySelector('textarea')?.placeholder).toBe('Message Desk'),
    );
    expect(page.textContent).not.toContain('Run your job now');
  });

  it('lets a manager restyle it, saving each pick', async () => {
    member.manages = true;

    await open('/ai-team/agent-1', EMPLOYEE.instructions);
    await press('Change its look');
    await vi.waitFor(() => expect(button('Violet')).toBeDefined());
    await press('Violet');
    await vi.waitFor(() => expect(server.saved).toHaveLength(1));
    // The next pick builds on the look the page shows.
    await vi.waitFor(() => expect(button('Violet')?.getAttribute('aria-pressed')).toBe('true'));
    await press('Cloud');
    await vi.waitFor(() => expect(server.saved).toHaveLength(2));

    expect(server.saved[1]).toEqual({
      avatarBody: 'cloud',
      avatarColor: 'violet',
      avatarExpression: 'attentive',
    });
  });
});
