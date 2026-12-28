import type { JsonValue, Op } from '@earendil-works/chord/delta';
import { copyJson } from '@earendil-works/chord/json';
import type { EntryRecord } from '@earendil-works/pi-durable';
import type { AgentWatchEvent } from '~/modules/agents/watchLines';
import { Entries, View } from './lockedView';

/** The value with every image the model was sent emptied: a chat shows the file, not its pages. */
const light = (value: JsonValue): JsonValue => {
  if (typeof value !== 'object' || value === null) return value;

  if (Array.isArray(value)) return value.map(light);

  const entries = Object.entries(value).map(([key, entry]): [string, JsonValue] => [
    key,
    light(entry),
  ]);

  const isImage = value['type'] === 'image' && typeof value['data'] === 'string';

  return { ...Object.fromEntries(entries), ...(isImage && { data: '' }) };
};

const lightOp = (op: Op): Op => {
  switch (op[0]) {
    case 'r':
      return ['r', light(op[1])];
    case 's':
      return ['s', op[1], light(op[2])];
    case 'p':
      return ['p', op[1], op[2], op[3], op[4].map(light)];
    default:
      return op;
  }
};

const JSON_ONLY = { omitUndefinedProperties: true };

export const lightEntries = (entries: EntryRecord[]) =>
  Entries.parse(light(copyJson(entries, JSON_ONLY)));

/**
 * A followed conversation without the images the model was sent: twenty pages of a scan are 7 MB,
 * which nobody who opens the chat needs.
 */
export async function* lightEvents(
  events: AsyncIterable<AgentWatchEvent>,
): AsyncGenerator<AgentWatchEvent> {
  for await (const event of events) {
    yield 'value' in event
      ? { value: View.parse(light(copyJson(event.value, JSON_ONLY))) }
      : { ops: event.ops.map(lightOp) };
  }
}
