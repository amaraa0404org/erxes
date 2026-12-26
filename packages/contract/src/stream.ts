import { PERSON_TOPICS, STREAM_TOPICS } from '@erxes/core-db/enums';
import { z } from 'zod';
import { LiveMode } from './values';

/** On `/personal/stream` only, with `inbox`: a person hears nothing else of their workspaces there. */
export const PersonTopic = z.enum(PERSON_TOPICS);

export const StreamTopic = z.union([
  z.enum(STREAM_TOPICS),
  PersonTopic,
  z.templateLiteral(['timeline:', z.string(), ':', z.string()]),
  z.templateLiteral(['automations.runs:', z.string()]),
  z.templateLiteral(['webhooks.deliveries:', z.string()]),
  z.templateLiteral(['broadcasts:', z.string()]),
  z.templateLiteral(['chat:', z.string()]),
  z.templateLiteral(['plugin:', z.string(), ':', z.string()]),
]);

export type StreamTopic = z.infer<typeof StreamTopic>;

export const StreamChanged = z.object({ topics: z.array(StreamTopic) });

export type StreamChanged = z.infer<typeof StreamChanged>;

/**
 * `typing`: a member or AI employee is writing in a conversation the listener is in, or in its
 * thread `threadId`. It comes again every 3 seconds while they write; a message of theirs sent
 * after `at` ends it.
 */
export const StreamTyping = z.object({
  channelId: z.string(),
  threadId: z.string().nullable(),
  userId: z.string(),
  at: z.iso.datetime(),
});

export type StreamTyping = z.infer<typeof StreamTyping>;

/**
 * What a stream tells: signals, never data.
 * - `hello`: it is open, and pushes, or polls while the server can't listen. `at` is the server's
 *   clock, and `run` names the server: a stream opened with both (`since`, `run`) tells what changed
 *   after that time. `resync`: it can't, so refetch everything;
 * - `changed`: the topics that changed;
 * - `typing`: a member or AI employee is writing in a chat conversation the member is in;
 * - `resync`: something may have been missed (big bursts, the server heard nothing for a while);
 * - `bye`: the session ended (signed out everywhere, member disabled): don't reconnect.
 */
export const StreamMessage = z.discriminatedUnion('event', [
  z.object({
    event: z.literal('hello'),
    data: z.object({ mode: LiveMode, at: z.number(), run: z.string(), resync: z.boolean() }),
  }),
  z.object({ event: z.literal('changed'), data: StreamChanged }),
  z.object({ event: z.literal('typing'), data: StreamTyping }),
  z.object({ event: z.literal('resync') }),
  z.object({ event: z.literal('bye'), data: z.object({ reason: z.string() }) }),
]);

export type StreamMessage = z.infer<typeof StreamMessage>;

/** What a browser says on its WebSocket now and then, and hears back while the connection is up. */
export const LIVE_PING = 'ping';

export const LIVE_PONG = 'pong';

/**
 * Core closes a WebSocket with this after it said everything, and gives its clock as the reason: the
 * browser opens another one, which any server can go on with. A number nothing between them closes
 * with.
 */
export const LIVE_REOPEN = 4012;

/** Closes one that says anything but `LIVE_PING`. */
export const LIVE_REFUSED = 1008;
