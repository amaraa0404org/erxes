// @vitest-environment happy-dom
import type { ChatChannel, ChatMessage, PersonalNotification } from '@erxes/core-contract';
import { act, createElement } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { MessageList } from '~/modules/chat/MessageList';
import { NotificationRows } from '~/modules/notifications/NotificationList';
import { mount, setUpSettings, unmount } from '~/modules/settings/__tests__/settingsHarness';

vi.mock('@module-federation/enhanced/runtime', () => ({
  registerRemotes: () => undefined,
  loadRemote: async () => ({}),
}));

vi.mock('~/modules/auth/session', () => ({
  useCan: () => () => true,
  useSession: () => ({ organization: { id: 'gobi' }, user: { id: 'saraa' } }),
}));

/** Ten to midnight, and an hour before the midnight before. */
const LATE = new Date(2026, 11, 22, 23, 50);
const DAY_BEFORE = new Date(2026, 11, 21, 23, 0);

const pageInfo = {
  hasNextPage: false,
  hasPreviousPage: false,
  startCursor: null,
  endCursor: null,
};

const message = (body: string, at: Date): ChatMessage => ({
  id: body,
  channelId: 'deals',
  threadId: null,
  replyToId: null,
  voice: null,
  replyTo: null,
  userId: 'bat',
  kind: 'message',
  source: 'erxes',
  author: null,
  body,
  mentions: [],
  fileIds: [],
  artifacts: [],
  sections: [],
  replyCount: 0,
  lastReplyAt: null,
  pinnedAt: null,
  pinnedBy: null,
  editedAt: null,
  deletedAt: null,
  createdAt: at.toISOString(),
  person: { id: 'bat', name: 'Bat', email: null, avatarUrl: null, kind: 'member' },
  reactions: [],
  repliers: [],
});

const CHANNEL: ChatChannel = {
  id: 'deals',
  kind: 'channel',
  name: 'Deals',
  topic: null,
  photoFileId: null,
  lastMessage: null,
  description: null,
  visibility: 'public',
  posting: 'everyone',
  allowedRoles: [],
  isDefault: false,
  createdBy: null,
  archivedAt: null,
  lastMessageAt: null,
  createdAt: DAY_BEFORE.toISOString(),
  updatedAt: DAY_BEFORE.toISOString(),
  membership: null,
  memberCount: 1,
  unreadCount: 0,
  mentionCount: 0,
  people: [],
  bridges: [],
  canManage: false,
  canPost: true,
};

const notification = (title: string, at: Date): PersonalNotification => ({
  id: title,
  orgId: 'gobi',
  source: 'core',
  kind: 'note',
  title,
  body: null,
  link: null,
  data: {},
  priority: 'normal',
  entityType: null,
  entityId: null,
  actorType: 'system',
  actorId: null,
  actorName: null,
  actorAvatarUrl: null,
  pluginName: null,
  pluginIcon: null,
  readAt: null,
  createdAt: at.toISOString(),
});

beforeAll(async () => {
  await setUpSettings();
  vi.stubGlobal('fetch', async (request: Request) =>
    Response.json({
      data: new URL(request.url).pathname.includes('messages')
        ? [message('Hello', LATE), message('Morning', DAY_BEFORE)]
        : [],
      pageInfo,
    }),
  );
}, 30_000);

afterEach(() => {
  unmount();
  vi.useRealTimers();
});

const midnight = () =>
  act(() => {
    vi.advanceTimersByTime(11 * 60_000);
  });

describe('a page left open past midnight', () => {
  it('calls the evening’s messages yesterday’s', async () => {
    vi.useFakeTimers({ now: LATE, toFake: ['Date', 'setInterval', 'clearInterval'] });

    const container = await mount(
      '/',
      'Hello',
      createElement(MessageList, { channel: CHANNEL, highlightId: null, onOpenThread: () => null }),
    );

    expect(container.textContent).toMatch(/Yesterday.*Morning.*Today.*Hello/);

    midnight();
    expect(container.textContent).toMatch(/December 21.*Morning.*Yesterday.*Hello/);
  });

  it('calls the evening’s notifications yesterday’s', async () => {
    vi.useFakeTimers({ now: LATE, toFake: ['Date', 'setInterval', 'clearInterval'] });

    const container = await mount(
      '/',
      'Hello',
      createElement(NotificationRows, {
        days: true,
        notifications: [notification('Hello', LATE), notification('Morning', DAY_BEFORE)],
      }),
    );

    expect(container.textContent).toMatch(/Today.*Hello.*Yesterday.*Morning/);

    midnight();
    expect(container.textContent).toMatch(/Yesterday.*Hello.*December 21.*Morning/);
  });
});
