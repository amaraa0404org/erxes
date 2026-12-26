// @vitest-environment happy-dom
import type { PersonalNotification } from '@erxes/core-contract';
import { act, createElement } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { i18n } from '~/i18n';
import { InboxContents } from '../InboxContents';
import { core, inboxOf, mount, notification, prepare, reset } from './inboxHarness';

const confirmed = notification('n1', {
  source: 'pms',
  kind: 'pms.reservation.confirmed',
  // What was sent beside the text: read only when there is no text to translate.
  title: 'As sent',
  body: 'As sent too',
  link: null,
  data: {
    text: {
      title: 'Reservation {{number}} confirmed',
      body: '{{nights}} nights from {{checkIn}}',
      values: { number: 'RS-000123', nights: 2, checkIn: '3 December' },
    },
  },
  actorType: 'plugin',
  actorId: 'pms',
});

/** The title and body a member reads on the notification's row in the inbox. */
const read = async (sent: PersonalNotification) => {
  core.workspaces = [inboxOf('lake', 'Lake House', [sent])];

  const inbox = createElement(InboxContents, { scope: {}, show: 'all', onPick: () => {} });
  const { container } = await mount(inbox, { personal: false });

  await vi.waitFor(() => expect(container.querySelector('article')).toBeTruthy());

  const title = container.querySelector('[data-open]')?.firstChild?.textContent ?? '';
  const body = container.querySelector('article p')?.textContent ?? '';

  return `${title} | ${body}`;
};

const inMongolian = async (run: () => Promise<void>) => {
  await act(async () => i18n.changeLanguage('mn'));

  try {
    await run();
  } finally {
    await act(async () => i18n.changeLanguage('en'));
  }
};

describe('a notification in the member’s language', () => {
  beforeAll(async () => {
    await prepare();
    // What a plugin's manifest `translations` add: its English text as the key.
    i18n.addResourceBundle('mn', 'pms', {
      'Reservation {{number}} confirmed': '{{number}} захиалга баталгаажлаа',
      '{{nights}} nights from {{checkIn}}': '{{checkIn}}-с {{nights}} шөнө',
    });
  });

  afterEach(reset);

  it('reads a plugin’s text in English with its values filled in', async () => {
    expect(await read(confirmed)).toBe(
      'Reservation RS-000123 confirmed | 2 nights from 3 December',
    );
  });

  it('fills in a value whose name is one of the translator’s own options', async () => {
    const named = {
      ...confirmed,
      data: { text: { title: 'From {{ns}} in {{lng}}', values: { ns: 'Front desk', lng: 'May' } } },
    };

    expect(await read(named)).toBe('From Front desk in May | As sent too');
  });

  it('reads the same notification in Mongolian once the member picks it', async () => {
    await inMongolian(async () => {
      expect(await read(confirmed)).toBe('RS-000123 захиалга баталгаажлаа | 3 December-с 2 шөнө');
    });
  });

  it('translates the title beside a body too long to have a translation', async () => {
    await inMongolian(async () => {
      const long = 'The boiler on floor {{floor}} is off. '.repeat(12).trim();

      const text = {
        title: 'Reservation {{number}} confirmed',
        body: long,
        values: { number: 'RS-1', floor: 3 },
      };

      expect(await read({ ...confirmed, data: { text } })).toBe(
        `RS-1 захиалга баталгаажлаа | ${long.replaceAll('{{floor}}', '3')}`,
      );
    });
  });

  it('keeps the English of a text the plugin has not translated', async () => {
    await inMongolian(async () => {
      const untranslated = {
        ...confirmed,
        data: { text: { title: 'Room {{room}} is out of order', values: { room: '204' } } },
      };

      expect(await read(untranslated)).toBe('Room 204 is out of order | As sent too');
    });
  });

  it('names the record a mention is on, in the member’s language', async () => {
    const mention = {
      ...confirmed,
      source: 'core',
      kind: 'core.note.mentioned',
      title: 'You were mentioned in a note on Bold Bat',
      body: '@Mia call Bold',
      data: { record: 'Bold Bat', context: 'on' },
    };

    expect(await read(mention)).toBe('You were mentioned in a note on Bold Bat | @Mia call Bold');

    await inMongolian(async () => {
      expect(await read(mention)).toBe('Bold Bat дээрх тэмдэглэлд таныг дурдсан | @Mia call Bold');
    });
  });

  it('shows a plugin’s notification as sent when it carries no text to translate', async () => {
    await inMongolian(async () => {
      expect(await read({ ...confirmed, data: {} })).toBe('As sent | As sent too');
    });
  });

  it('still names core’s own kinds by kind', async () => {
    await inMongolian(async () => {
      const assigned = {
        ...confirmed,
        source: 'core',
        kind: 'core.customer.assigned',
        title: 'A customer was assigned to you',
        body: null,
        data: {},
      };

      expect(await read(assigned)).toBe('Танд харилцагч оноолоо | ');
    });
  });
});
