import { EmailMessage } from 'cloudflare:email';
import { env, waitUntil } from 'cloudflare:workers';
import { useExtensions } from '~/extensions/extensions';
import { extensionOf } from '~/extensions/loadExtensions';
import { setBindings } from '~/lib/platform';
import { refuseBypassingRole } from '~/lib/runtimeRole';
import { loadSigningKeys } from '~/lib/signing';
import type { HandMessage } from '~/modules/agents/agentRun';
import { joinJobs } from '~/modules/jobs/runner';
import { argon2id } from './argon2';
import { backgroundCore, backgroundName, objectNamed, readName } from './cores';
import { EXTENSIONS } from '~/worker/extensions';

/** The background core a lease names, before the id of the conversation it opened (`AgentDatabase`). */
const agentServer = (owner: string) => {
  const name = owner.slice(0, owner.lastIndexOf(':'));

  return readName(name).deploy === null || name === backgroundName()
    ? null
    : (...handed: Parameters<HandMessage>) => objectNamed(name).takeMessage(...handed);
};

// What core's code reaches through this Worker, and its extensions: once, before its requests, jobs
// or `Core` use them.
setBindings({
  argon2id,
  files: env.FILES,
  sendMail: ({ from, to, raw }) => env.EMAIL.send(new EmailMessage(from, to, raw)),
  runner: () => env.RUNNER.get(env.RUNNER.newUniqueId()),
  waitUntil,
  submitMessage: async (message, waits) => (await backgroundCore()).submitMessage(message, waits),
  recoverAgents: async () => (await backgroundCore()).recoverAgents(),
  server: backgroundName,
  agentServer,
  countFailure: ({ orgId, path, code }) =>
    env.FAILURES?.writeDataPoint({ indexes: [orgId], blobs: [path, code] }),
});

useExtensions(
  await Promise.all(Object.entries(EXTENSIONS).map(([name, module]) => extensionOf(name, module))),
);

/** What a request or a job needs besides its connections, once for each copy of this Worker. */
export const prepareCore = async () => {
  loadSigningKeys();
  await Promise.all([refuseBypassingRole(), joinJobs()]);
};
