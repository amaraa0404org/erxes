import type { Notification } from '@erxes/core-contract';
import { describe, expect, it } from 'vite-plus/test';
import { mergeNotificationPages } from '../workspaceNotifications';

const at = (id: string, minute: number): Notification => ({
  id,
  source: 'core',
  kind: 'core.note.mentioned',
  title: id,
  body: null,
  link: null,
  data: {},
  priority: 'normal',
  entityType: null,
  entityId: null,
  actorType: 'system',
  actorId: null,
  readAt: null,
  createdAt: new Date(Date.UTC(2026, 11, 16, 9, minute)).toISOString(),
});

const ids = (pages: Parameters<typeof mergeNotificationPages>[0]) =>
  mergeNotificationPages(pages).map(({ orgId, notification }) => `${orgId}:${notification.id}`);

describe('one inbox across organisations', () => {
  it('lists every organisation’s notifications newest first', () => {
    expect(
      ids([
        {
          items: [
            { orgId: 'tuul', notification: at('t2', 30) },
            { orgId: 'tuul', notification: at('t1', 10) },
            { orgId: 'northwind', notification: at('n1', 20) },
          ],
          cursors: { tuul: null, northwind: null },
          failures: [],
        },
      ]),
    ).toEqual(['tuul:t2', 'northwind:n1', 'tuul:t1']);
  });

  it('holds back what an organisation with more pages might still come before', () => {
    const first = {
      items: [
        { orgId: 'tuul', notification: at('t3', 50) },
        { orgId: 'tuul', notification: at('t2', 40) },
        { orgId: 'northwind', notification: at('n2', 45) },
        { orgId: 'northwind', notification: at('n1', 5) },
      ],
      // Tuul has more after 40; Northwind has no more.
      cursors: { tuul: 't2', northwind: null },
      failures: [],
    };

    expect(ids([first])).toEqual(['tuul:t3', 'northwind:n2', 'tuul:t2']);

    const second = {
      items: [{ orgId: 'tuul', notification: at('t1', 20) }],
      cursors: { tuul: null, northwind: null },
      failures: [],
    };

    expect(ids([first, second])).toEqual([
      'tuul:t3',
      'northwind:n2',
      'tuul:t2',
      'tuul:t1',
      'northwind:n1',
    ]);
  });
});
