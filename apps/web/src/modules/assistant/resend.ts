import { AssistantMentions, type AssistantMessagePart } from '@erxes/core-contract';
import { type TranscriptMessage, userText } from './transcriptRows';

/** What a member sends. Core adds the rest (who wrote it, the workflow) and refuses it from here. */
const SENT = new Set([
  'text',
  'data-mentions',
  'data-page',
  'data-files',
  'data-selections',
  'data-action',
]);

const has = (parts: AssistantMessagePart[], type: string) =>
  parts.some((part) => part.type === type);

/** A stored message's parts, as they were sent. */
const sentParts = (parts: AssistantMessagePart[]) => parts.filter(({ type }) => SENT.has(type));

/** The last message a member wrote, to send again; undefined when a plugin or a workflow asked. */
export const lastSent = (messages: TranscriptMessage[]) => {
  const last = messages.findLast((message) => message.role === 'user');

  if (last?.role !== 'user' || last.postedBy || has(last.parts, 'data-automation'))
    return undefined;

  const parts = sentParts(last.parts);

  return parts.length > 0 ? parts : undefined;
};

/** Whether its words can be changed: a pressed button's cannot, they name what it did. */
export const isEditable = (parts: AssistantMessagePart[]) =>
  Boolean(userText(parts)) && !has(parts, 'data-action') && !has(parts, 'data-automation');

/** The message with other words: its files and page stay, and the mentions still in it. */
export const rewritten = (parts: AssistantMessagePart[], text: string): AssistantMessagePart[] => [
  { type: 'text', text },
  ...sentParts(parts).flatMap((part) => {
    if (part.type === 'text') return [];

    if (part.type !== 'data-mentions') return [part];

    const mentions = (AssistantMentions.safeParse(part['data']).data?.mentions ?? []).filter(
      ({ label }) => text.includes(`@${label}`),
    );

    return mentions.length > 0 ? [{ type: 'data-mentions', data: { mentions } }] : [];
  }),
];
