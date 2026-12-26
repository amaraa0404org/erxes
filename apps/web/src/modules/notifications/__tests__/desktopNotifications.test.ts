// @vitest-environment happy-dom
import { getDefaultStore } from 'jotai';
import { act, createElement } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { i18n } from '~/i18n';
import { useSeenReply } from '~/modules/assistant/useSeenReply';
import { chatOpenState, chatViewState } from '~/modules/chat/chatState';
import { useNotificationAlerts } from '../useNotificationAlerts';
import { core, inboxOf, invitationTo, mount, notification, prepare, reset } from './inboxHarness';

const popups: { title: string; body?: string }[] = [];

class FakePopup extends EventTarget {
  static permission = 'granted';

  constructor(title: string, options?: { body?: string }) {
    super();
    popups.push({ title, body: options?.body });
  }

  close() {
    return undefined;
  }
}

const Alerts = () => {
  useSeenReply('focused', 12);
  useNotificationAlerts();

  return null;
};

const start = (options: { personal: boolean }) => mount(createElement(Alerts), options);
const bodies = () => popups.map(({ body }) => body);

/** Where the person is: in this tab, or anywhere else. */
const look = (visible: boolean, focused = visible) => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(visible ? 'visible' : 'hidden');
  vi.spyOn(document, 'hasFocus').mockReturnValue(focused);
};

const told = (id: string, kind: string, link: string) =>
  notification(id, { kind, link, body: id, title: 'Batzorig mentioned you' });

const reply = (id: string, createdAt: string) =>
  notification(id, {
    kind: 'core.assistant.reply',
    link: `/assistant?thread=${id}`,
    body: id,
    createdAt,
  });

beforeAll(prepare);

beforeEach(() => {
  vi.stubGlobal('Notification', FakePopup);
  popups.length = 0;
  look(false);
});

afterEach(async () => {
  reset();
  await i18n.changeLanguage('en');
});

describe('desktop popups on a server without accounts', () => {
  it('pops a plugin’s notification up in the member’s language, once its words are there', async () => {
    const plugins = new EventTarget();

    core.pluginsReady = new Promise((resolve) =>
      plugins.addEventListener('ready', () => resolve(), { once: true }),
    );
    core.plugins = [
      {
        name: 'pms',
        manifest: {
          translations: {
            mn: { 'Reservation {{number}} confirmed': '{{number}} захиалга баталгаажлаа' },
          },
        },
      },
    ];
    await i18n.changeLanguage('mn');

    const { refresh } = await start({ personal: false });
    const text = { title: 'Reservation {{number}} confirmed', values: { number: 'RS-000123' } };

    core.workspaces = [
      inboxOf('lake', 'Lake House', [
        notification('n1', {
          source: 'pms',
          kind: 'pms.reservation.confirmed',
          title: 'Reservation RS-000123 confirmed',
          actorType: 'plugin',
          data: { text },
        }),
      ]),
    ];

    const refreshed = refresh();

    // The plugin's translations have not arrived: nothing is shown in English meanwhile.
    expect(popups).toEqual([]);

    await act(async () => plugins.dispatchEvent(new Event('ready')));
    await refreshed;

    await vi.waitFor(() =>
      expect(popups).toEqual([{ title: 'RS-000123 захиалга баталгаажлаа', body: undefined }]),
    );
  });

  it('pops chat up with erxes in front, except the conversation chat is showing', async () => {
    look(true);

    // Chat open on #general, as the member left it.
    getDefaultStore().set(chatOpenState, true);
    getDefaultStore().set(chatViewState, {
      channelId: 'general',
      thread: null,
      details: null,
      artifact: null,
    });

    const { refresh } = await start({ personal: false });

    core.workspaces = [
      inboxOf('lake', 'Lake House', [
        told('in the open conversation', 'core.chat.mentioned', '/chat/general'),
        told('in another channel', 'core.chat.mentioned', '/chat/sales?thread=t1'),
        told('a direct message', 'core.chat.direct', '/chat/dm1'),
        told('needs help', 'core.assistant.escalation', '/contacts/c2'),
        told('ready', 'core.assistant.reply', '/assistant?thread=t1'),
        {
          ...told('already looking', 'core.assistant.reply', '/assistant?thread=focused'),
          entityId: 'focused',
          data: { answer: 12 },
        },
        told('a failure', 'core.automation.failed', '/automations/w'),
        told('a note', 'core.note.mentioned', '/contacts/c1'),
      ]),
    ];
    await refresh();

    await vi.waitFor(() =>
      expect(bodies()).toEqual([
        'in another channel',
        'a direct message',
        'needs help',
        'ready',
        'a failure',
      ]),
    );
  });

  it('pops everything up while erxes is visible but another window has the focus', async () => {
    look(true, false);

    const { refresh } = await start({ personal: false });

    core.workspaces = [
      inboxOf('lake', 'Lake House', [told('a note', 'core.note.mentioned', '/contacts/c1')]),
    ];
    await refresh();

    await vi.waitFor(() => expect(bodies()).toEqual(['a note']));
  });

  it('does not reannounce old unread replies when newer ones are read', async () => {
    const current = Array.from({ length: 10 }, (_, i) =>
      reply(`current ${i}`, `2026-01-02T00:00:${20 - i}.000Z`),
    );

    core.workspaces = [inboxOf('lake', 'Lake House', current)];

    const { refresh } = await start({ personal: false });

    core.workspaces = [
      inboxOf('lake', 'Lake House', [
        reply('new', '2026-01-03T00:00:00.000Z'),
        ...current.slice(5),
        reply('old', '2026-01-01T00:00:00.000Z'),
      ]),
    ];
    await refresh();
    await vi.waitFor(() => expect(bodies()).toEqual(['new']));
  });

  it('finds an unread alert behind a page of notifications read on another device', async () => {
    const { refresh } = await start({ personal: false });

    core.workspaces = [
      inboxOf('lake', 'Lake House', [
        ...Array.from({ length: 20 }, (_, i) => ({
          ...reply(`read ${i}`, '2026-01-03T00:00:00.000Z'),
          readAt: '2026-01-04T00:00:00.000Z',
        })),
        reply('missed', '2026-01-02T00:00:00.000Z'),
      ]),
    ];
    await refresh();
    await vi.waitFor(() => expect(bodies()).toEqual(['missed']));
  });

  it('announces an earlier transaction that commits after a first look at everything', async () => {
    const current = reply('current', '2026-01-02T00:00:00.000Z');

    core.workspaces = [inboxOf('lake', 'Lake House', [current])];

    const { refresh } = await start({ personal: false });

    core.workspaces = [
      inboxOf('lake', 'Lake House', [
        { ...current, readAt: '2026-01-03T00:00:00.000Z' },
        reply('late', '2026-01-01T00:00:00.000Z'),
      ]),
    ];
    await refresh();
    await vi.waitFor(() => expect(bodies()).toEqual(['late']));
  });
});

const note = (body: string, priority: 'normal' | 'high' = 'normal') =>
  notification(body, { body, priority, link: '/contacts/c1' });

describe('a person’s alerts from every workspace', () => {
  it('pops up what comes in each workspace and names it', async () => {
    core.workspaces = [inboxOf('lake', 'Lake House'), inboxOf('gobi', 'Gobi Cashmere')];

    const { refresh } = await start({ personal: true });

    core.workspaces = [
      inboxOf('lake', 'Lake House', [note('here')]),
      inboxOf('gobi', 'Gobi Cashmere', [note('elsewhere')]),
    ];
    await refresh();

    await vi.waitFor(() => expect(popups).toHaveLength(2));
    expect(bodies()).toContain('Gobi Cashmere\nelsewhere');
    expect(bodies()).toContain('Lake House\nhere');
  });

  it('names no workspace to a person who has one', async () => {
    core.workspaces = [inboxOf('lake', 'Lake House')];

    const { refresh } = await start({ personal: true });

    core.workspaces = [inboxOf('lake', 'Lake House', [note('here')])];
    await refresh();

    await vi.waitFor(() => expect(bodies()).toEqual(['here']));
  });

  it('is quiet about what a workspace just joined already held', async () => {
    core.workspaces = [inboxOf('lake', 'Lake House')];

    const { refresh } = await start({ personal: true });

    core.workspaces = [
      inboxOf('lake', 'Lake House'),
      inboxOf('gobi', 'Gobi Cashmere', [note('from before')]),
    ];
    await refresh();
    expect(popups).toEqual([]);

    core.workspaces = [
      inboxOf('lake', 'Lake House'),
      inboxOf('gobi', 'Gobi Cashmere', [note('since'), note('from before')]),
    ];
    await refresh();
    await vi.waitFor(() => expect(bodies()).toEqual(['Gobi Cashmere\nsince']));
  });

  it('leaves it to the erxes tab the person is in', async () => {
    // Held by the tab in front, as the browser tells every tab.
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        query: async () => ({ held: [{ name: 'erxes-front-tab' }] }),
        request: async () => {},
      },
    });
    core.workspaces = [inboxOf('lake', 'Lake House')];

    const { refresh } = await start({ personal: true });

    core.workspaces = [inboxOf('lake', 'Lake House', [note('here')])];
    await refresh();
    Reflect.deleteProperty(navigator, 'locks');

    expect(popups).toEqual([]);
  });

  it('toasts an invitation once in the tab in front, and never pops it up', async () => {
    look(true);
    core.workspaces = [inboxOf('lake', 'Lake House')];

    const { refresh } = await start({ personal: true });

    core.invitations = [invitationTo('northwind', 'Northwind')];
    await refresh();
    await refresh();

    expect(document.body.textContent?.split('Invitation to Northwind')).toHaveLength(2);
    expect(document.body.textContent).toContain('Nomin · Member');
    expect(popups).toEqual([]);
  });

  it('tells nothing of an invitation in a tab in the background', async () => {
    core.workspaces = [inboxOf('lake', 'Lake House')];

    const { refresh } = await start({ personal: true });

    core.invitations = [invitationTo('northwind', 'Northwind')];
    await refresh();

    expect(document.body.textContent).not.toContain('Northwind');
    expect(popups).toEqual([]);
  });

  it('toasts only what is important, naming the workspace', async () => {
    look(true);
    core.workspaces = [inboxOf('lake', 'Lake House'), inboxOf('gobi', 'Gobi Cashmere')];

    const { refresh } = await start({ personal: true });

    core.workspaces = [
      inboxOf('lake', 'Lake House', [note('an ordinary note')]),
      inboxOf('gobi', 'Gobi Cashmere', [note('email is halted', 'high')]),
    ];
    await refresh();

    expect(document.body.textContent).toContain('Gobi Cashmere · email is halted');
    expect(document.body.textContent).not.toContain('an ordinary note');
  });
});
