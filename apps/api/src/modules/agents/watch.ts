import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ConversationId, EntryQuery, Harness } from '@earendil-works/pi-durable';
import { endRequestPool } from '@erxes/core-db';
import { Repeater } from '@repeaterjs/repeater';
import { z } from 'zod';
import { isDraining } from '~/lib/lifecycle';
import { logger } from '~/logger';
import { liveHub } from '~/modules/live/hub';
import type { Agent, AgentScope } from './agent';
import { agentAway } from './agentHost';
import type { AgentObject, WatchRequest } from './agentObject';
import { holdHere, watchHold } from './host';
import { agentNamed } from './names';
import { openHarness, storageKeyOf } from './openHarness';
import { StorageBusy } from './storage';
import { type AgentWatchEvent, eventsIn, watchLines } from './watchLines';

const WINDOW = { min: 100, max: 200 };

const log = logger.child({ component: 'agents' });

const readOnly = async <T>(
  agent: Agent,
  scope: AgentScope,
  read: (harness: Harness) => Promise<T>,
) => {
  const { harness } = await openHarness(agent, scope, true);

  try {
    return await read(harness);
  } finally {
    await harness.close(BACKGROUND_CONTEXT);
  }
};

/** Reads a conversation as stored: a read-only Harness over what was committed, with no setup. */
const readView = (agent: Agent, scope: AgentScope, conversationId: ConversationId) =>
  readOnly(agent, scope, async (harness) => {
    const conversation = await harness.conversation(conversationId, BACKGROUND_CONTEXT);

    if (!conversation) return null;

    const watch = await conversation.watch(BACKGROUND_CONTEXT, WINDOW);

    await watch.stop();

    return watch.value;
  });

/**
 * The conversation as this server commits it, until the client leaves or the Harness closes. A
 * change waits until the client took the one before, so pi folds the changes made meanwhile.
 */
const changesOf = (harness: Harness, conversationId: ConversationId, signal: AbortSignal) =>
  new Repeater<AgentWatchEvent>(async (push, stop) => {
    const conversation = await harness.conversation(conversationId, BACKGROUND_CONTEXT);

    if (!conversation) {
      stop();

      return;
    }

    const watch = await conversation.watch(BACKGROUND_CONTEXT, WINDOW);
    const end = () => stop();

    signal.addEventListener('abort', end, { once: true });
    liveHub().on('closing', end);
    void watch.closed.finally(end);
    watch.start(async (call) => {
      if (call.kind === 'value') await push({ ops: call.ops });
    });

    // It may have gone before anybody listened for that.
    if (signal.aborted) end();

    await push({ value: watch.value });

    if (isDraining()) end();

    await stop;
    signal.removeEventListener('abort', end);
    liveHub().off('closing', end);
    await watch.stop();
  });

type Held = Awaited<ReturnType<typeof watchHold>>;

async function* heldEvents(
  { harness, release }: Held,
  conversationId: ConversationId,
  signal: AbortSignal,
): AsyncGenerator<AgentWatchEvent> {
  try {
    yield* changesOf(harness, conversationId, signal);
  } finally {
    release();
  }
}

/** The events of a conversation, or why this server can't follow it. */
type Followed = { events: AsyncGenerator<AgentWatchEvent> } | { error: unknown };

const followHere = async (
  agent: Agent,
  scope: AgentScope,
  conversationId: ConversationId,
  signal: AbortSignal,
): Promise<Followed> => {
  if (isDraining()) return { error: new StorageBusy('This server stops') };

  try {
    return {
      events: heldEvents(await watchHold(agent, scope), conversationId, signal),
    };
  } catch (error) {
    return { error };
  }
};

/** The status of an object's answer when another server runs its conversation. */
const BUSY = 409;

/** `followFar` wrote it. */
const Asked = z.custom<WatchRequest>((value) => typeof value === 'object' && value !== null);

/**
 * Follows a conversation in its object, for `followFar`: until whoever asked has gone (`signal`) or
 * the Harness closes.
 */
export const watchHere = async (asked: unknown, signal: AbortSignal) => {
  const { agent, scope, conversationId } = Asked.parse(asked);
  const gone = new AbortController();
  const ends = AbortSignal.any([signal, gone.signal]);
  const followed = await followHere(agentNamed(agent), scope, conversationId, ends);

  if ('error' in followed) {
    const { error } = followed;

    if (error instanceof StorageBusy) return new Response(null, { status: BUSY });

    log.warn({ err: error, key: scope.key }, 'agents: could not open a conversation to follow it');

    return new Response(null, { status: 500 });
  }

  const { events } = followed;

  const leave = () => {
    signal.removeEventListener('abort', leave);
    gone.abort();
    events.return(undefined).catch((error: unknown) => {
      log.warn({ err: error, key: scope.key }, 'agents: could not end the watch of a conversation');
    });
  };

  // One that has gone already ends the events by itself, once they begin (`changesOf`).
  signal.addEventListener('abort', leave, { once: true });

  return new Response(watchLines(events, leave));
};

/**
 * Follows a conversation through its object. The request may take hours, and holds no connection to
 * Postgres meanwhile.
 */
const followFar = async (
  away: AgentObject,
  watched: WatchRequest,
  signal: AbortSignal,
): Promise<Followed> => {
  await endRequestPool();

  try {
    const { status, body } = await away.watch(watched, signal);

    if (body && status === 200) return { events: eventsIn(body, signal) };

    await body?.cancel().catch(() => undefined);

    return {
      error:
        status === BUSY
          ? new StorageBusy('Another server runs this conversation')
          : new Error('The conversation could not be opened'),
    };
  } catch (error) {
    return { error };
  }
};

/**
 * Follows one conversation. The server running it streams each change as it commits, until the
 * client leaves or the Harness closes. Another server, or one that can't set the agent up now,
 * sends what is stored, without setup, and ends; the client watches again a moment later.
 */
export async function* watchConversation(
  agent: Agent,
  scope: AgentScope,
  conversationId: ConversationId,
  signal: AbortSignal,
): AsyncGenerator<AgentWatchEvent> {
  const away = agentAway({ orgId: scope.orgId, storageKey: storageKeyOf(agent, scope.key) });

  const followed = away
    ? await followFar(away, { agent: agent.name, scope, conversationId }, signal)
    : await followHere(agent, scope, conversationId, signal);

  if ('events' in followed) {
    yield* followed.events;

    return;
  }

  const value = await readView(agent, scope, conversationId);

  if (value) yield { value };
  else if (!(followed.error instanceof StorageBusy)) throw followed.error;
}

export type HistoryQuery = Omit<EntryQuery, 'conversationId'>;

const pageOf = async (
  harness: Harness,
  conversationId: ConversationId,
  query: HistoryQuery,
  limit: number,
) => {
  const conversation = await harness.conversation(conversationId, BACKGROUND_CONTEXT);

  if (!conversation) return { entries: [], more: false };

  const page = await conversation.entries(query, limit, undefined, BACKGROUND_CONTEXT);

  return { entries: [...page.items], more: page.next !== undefined };
};

export const readConversationEntries = async (
  agent: Agent,
  scope: AgentScope,
  conversationId: ConversationId,
  query: HistoryQuery,
  limit: number,
) => {
  const held = await holdHere(agent, scope);

  if (!held) {
    return readOnly(agent, scope, (harness) => pageOf(harness, conversationId, query, limit));
  }

  try {
    return await pageOf(held.harness, conversationId, query, limit);
  } finally {
    held.release();
  }
};
