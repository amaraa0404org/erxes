import { StreamTopic } from '@erxes/core-contract';
import { PERSON_TOPICS, STREAM_TOPICS } from '@erxes/core-db/enums';
import { describe, expect, it } from 'vite-plus/test';
import { parseSignal } from '~/modules/live/signals';

const topicOf = (t: unknown) => parseSignal(JSON.stringify({ o: 'org', k: 'topic', t }));

/** Topics, and what is almost one. */
const SAID = [
  ...STREAM_TOPICS,
  ...PERSON_TOPICS,
  'timeline:customer:1',
  'timeline:customer:',
  'timeline::1',
  'timeline:customer',
  'timeline:a\nb:c',
  'timeline',
  'automations.runs:1',
  'automations.runs',
  'automations.catalog:1',
  'webhooks.deliveries:1',
  'webhooks.deliveries',
  'broadcasts:1',
  'broadcasts',
  'chat:1',
  'chat:',
  'chats',
  ' chat',
  'plugin:hr:leave:wKbpQmWs3Aj7WXjc2',
  'plugin:hr:',
  'plugin:hr',
  'Inbox',
  '',
  1,
  null,
];

describe('a notice on core_live', () => {
  it.each(SAID)('names the topics of the contract and no other: %j', (topic) => {
    expect(topicOf(topic) !== null).toBe(StreamTopic.safeParse(topic).success);
  });

  it('says whom it is for, or that it is for everyone', () => {
    const inbox = { o: 'org', k: 'topic', t: 'inbox' };

    expect(parseSignal(JSON.stringify({ ...inbox, u: ['a', 'b'] }))).toEqual({
      ...inbox,
      u: ['a', 'b'],
    });
    expect(parseSignal(JSON.stringify(inbox))).toEqual(inbox);
    expect(parseSignal(JSON.stringify({ ...inbox, u: 'a' }))).toBeNull();
  });

  it('is read whole, or not at all', () => {
    const at = '2026-12-01T00:00:00.000Z';
    const typing = { o: 'org', k: 'typing', c: 'channel', t: null, w: 'member', at };
    const person = { o: '', k: 'person', t: 'workspaces', a: 'account', e: null };

    expect(parseSignal(JSON.stringify(typing))).toEqual({ ...typing, at: new Date(at) });
    expect(parseSignal(JSON.stringify({ ...typing, at: 'now' }))).toBeNull();
    expect(parseSignal(JSON.stringify(person))).toEqual(person);
    expect(parseSignal(JSON.stringify({ ...person, t: 'inbox' }))).toBeNull();
    expect(parseSignal('{"o":"org","k":"standing"}')).toEqual({ o: 'org', k: 'standing' });
    expect(parseSignal('{"o":"org","k":"agent-evict","s":["a"]}')).toMatchObject({ s: ['a'] });
    expect(parseSignal('{"o":"org","k":"agent-stop","s":["a"]}')).toBeNull();

    for (const unreadable of ['', '{', 'null', '[]', '{"k":"resync"}', '{"o":"org","k":"other"}'])
      expect(parseSignal(unreadable)).toBeNull();
  });
});
