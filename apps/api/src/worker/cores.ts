import { env } from 'cloudflare:workers';
import type { HandMessage } from '~/modules/agents/agentRun';
import { objectNamed } from './objects';

/** The role of the core that ran Discord and the agents, in its name after its deploy. */
const BACKGROUND = '/background';

const coreNamed = (name: string) => objectNamed(env.CORE, name, env.CORE_LOCATION);

/** Tells the background core of the deploy before, if one still runs, that this deploy does. */
export const announceDeploy = () =>
  coreNamed('deploys').announce({ deploy: env.VERSION.timestamp, byCron: true, works: true });

/**
 * Hands messages to the background core a lease names, before the id of the conversation it opened
 * (`AgentDatabase`): it ends the turns it began, and takes what comes during one.
 */
export const leaseHolder = (owner: string): HandMessage | null => {
  const name = owner.slice(0, owner.lastIndexOf(':'));

  return name.endsWith(BACKGROUND) ? (...handed) => coreNamed(name).takeMessage(...handed) : null;
};
