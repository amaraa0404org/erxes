import type { Conversation } from '~/modules/agents/agentHost';
import type { AgentObject } from '~/modules/agents/agentObject';
import type { LiveSignal } from '~/modules/live/signals';
import type { LiveRoom } from '../live/rooms';

/** What the doorbell calls of an agent that is open (`Agent`): as of a browsers' room. */
export type AgentRoom = Pick<LiveRoom, 'tell' | 'beginAgain'>;

/** What core calls of the object that runs a conversation (`agentObject`). */
export interface AgentCalls extends AgentRoom, Omit<AgentObject, 'watch'> {
  /** Follows the conversation: the answer to a request goes on until its caller leaves. */
  fetch: (request: Request) => Promise<Response>;
}

/** The name of the object that runs a conversation. */
export const objectName = ({ orgId, storageKey }: Conversation) => `${orgId}:${storageKey}`;

/** The conversation an object of this name runs. */
export const conversationOf = (name = ''): Conversation => {
  const at = name.indexOf(':');

  return { orgId: name.slice(0, at), storageKey: name.slice(at + 1) };
};

const PREFIX = 'agent:';

/** What the doorbell knows an open agent by, beside its browsers' rooms. */
export const roomOfAgent = (conversation: Conversation) => `${PREFIX}${objectName(conversation)}`;

/** The name of the object behind such a room; null for one of browsers. */
export const objectOfRoom = (room: string) =>
  room.startsWith(PREFIX) ? room.slice(PREFIX.length) : null;

/** What an agent hears of, as `keysOfSignal` names it. */
export const keysOfAgent = (conversation: Conversation) => [
  `agents:${conversation.orgId}`,
  roomOfAgent(conversation),
];

/** Whether a signal its organisation's agents hear is for this room. */
export const isFor = (signal: LiveSignal, room: string) =>
  signal.k !== 'agent-evict' ||
  signal.s.some((prefix) => room.startsWith(roomOfAgent({ orgId: signal.o, storageKey: prefix })));
