import { setTimeout as sleep } from 'node:timers/promises';
import { env } from 'cloudflare:workers';
import type { Conversation } from '~/modules/agents/agentHost';
import type { AgentObject } from '~/modules/agents/agentObject';
import { objectNamed } from '../objects';
import { objectName } from './agentRooms';

/** How often, and how far apart, a message is sent again after its object started anew. */
const TRIES = 5;

const TRY_AGAIN_MS = 1000;

/** Whether the object ended during the call, or before it: its next one goes on with the message. */
const hasStartedAnew = (error: unknown) =>
  error instanceof Error &&
  !('overloaded' in error && error.overloaded) &&
  (('retryable' in error && error.retryable === true) ||
    ('durableObjectReset' in error && error.durableObjectReset === true));

/** How others reach the object that runs a conversation (`Agent`). */
export const agentObject = (conversation: Conversation): AgentObject => {
  // Each time a new stub: after an error one may stay broken.
  const object = () => objectNamed(env.AGENT, objectName(conversation), env.CORE_LOCATION);

  /** Sent again it is the same message (`requestId`), so its caller gets the answer to the first. */
  const submit = async (
    args: Parameters<AgentObject['submitMessage']>,
    tries = TRIES,
  ): ReturnType<AgentObject['submitMessage']> => {
    try {
      return await object().submitMessage(...args);
    } catch (error) {
      if (tries <= 1 || !hasStartedAnew(error)) throw error;
    }

    await sleep(TRY_AGAIN_MS);

    return submit(args, tries - 1);
  };

  return {
    submitMessage: (...args) => submit(args),
    stop: () => object().stop(),
    close: () => object().close(),
    resume: () => object().resume(),
    watch: (watched, signal) =>
      object().fetch(
        new Request('https://agent/watch', {
          method: 'POST',
          body: JSON.stringify(watched),
          signal,
        }),
      ),
  };
};
