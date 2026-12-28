import type { Op } from '@earendil-works/chord/delta';
import type { ConversationView } from '@earendil-works/pi-durable';
import { z } from 'zod';
import { logger } from '~/logger';
import { every } from '~/modules/live/every';

/** A conversation as a browser follows it: the view, then the Chord operations of each change. */
export type AgentWatchEvent = { value: ConversationView } | { ops: readonly Op[] };

/** The object that runs the conversation wrote them (`watchLines`). */
const Event = z.custom<AgentWatchEvent>((value) => typeof value === 'object' && value !== null);

/** How often an empty line goes out: an answer nobody reads any more ends only when it is written to. */
const BEAT_MS = 20_000;

const log = logger.child({ component: 'agents' });

/**
 * What an object tells of its conversation, one event a line. The next event is asked for once the
 * one before was taken, so pi folds the changes made meanwhile. `leave` ends the events: it is called
 * once, however the stream ends.
 */
export const watchLines = (events: AsyncIterator<AgentWatchEvent>, leave: () => void) => {
  const encoder = new TextEncoder();
  let endBeats: (() => void) | null = null;

  const finish = () => {
    if (!endBeats) return;

    endBeats();
    endBeats = null;
    leave();
  };

  return new ReadableStream<Uint8Array>({
    start: (controller) => {
      endBeats = every(BEAT_MS, () => {
        try {
          controller.enqueue(encoder.encode('\n'));
        } catch {
          // Its reader has gone, and nobody said so.
          finish();
        }
      });
    },
    pull: async (controller) => {
      try {
        const next = await events.next();

        if (!next.done) {
          controller.enqueue(encoder.encode(`${JSON.stringify(next.value)}\n`));

          return;
        }

        controller.close();
      } catch (error) {
        finish();

        throw error;
      }

      finish();
    },
    cancel: finish,
  });
};

/** The lines in a text that comes in pieces: a view of megabytes comes in many. */
async function* linesIn(text: AsyncIterable<string>) {
  let line: string[] = [];

  for await (const piece of text) {
    const [end = '', ...next] = piece.split('\n');

    line.push(end);

    for (const begun of next) {
      yield line.join('');
      line = [begun];
    }
  }
}

/**
 * The events `watchLines` wrote, until the reader leaves. When the object ends in the middle, so do
 * they: the client watches again.
 */
export async function* eventsIn(
  lines: ReadableStream<Uint8Array<ArrayBuffer>>,
  signal: AbortSignal,
): AsyncGenerator<AgentWatchEvent> {
  try {
    const text = lines.pipeThrough(new TextDecoderStream(), { signal });

    for await (const line of linesIn(text)) if (line) yield Event.parse(JSON.parse(line));
  } catch (error) {
    if (!signal.aborted) log.info({ err: error }, 'agents: the object of a conversation ended');
  }
}
