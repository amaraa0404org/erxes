import { EmailMessage } from 'cloudflare:email';
import { env, waitUntil } from 'cloudflare:workers';
import { useExtensions } from '~/extensions/extensions';
import { extensionOf } from '~/extensions/loadExtensions';
import { setBindings } from '~/lib/platform';
import { refuseBypassingRole } from '~/lib/runtimeRole';
import { loadSigningKeys } from '~/lib/signing';
import { joinJobs } from '~/modules/jobs/runner';
import { syncPluginSecrets } from '~/modules/plugins/plugins.service';
import { EXTENSIONS } from '~/worker/extensions';
import { agentObject } from './agents/agentObjects';
import { argon2id } from './argon2';
import { leaseHolder } from './cores';
import { preparing } from './requests';

// What core's code reaches through this Worker, and its extensions: once, before its requests, jobs
// or agents use them.
setBindings({
  argon2id,
  files: env.FILES,
  sendMail: ({ from, to, raw }) => env.EMAIL.send(new EmailMessage(from, to, raw)),
  runner: () => env.RUNNER.get(env.RUNNER.newUniqueId()),
  waitUntil,
  agentObject,
  leaseHolder,
  countFailure: ({ orgId, path, code }) =>
    env.FAILURES?.writeDataPoint({ indexes: [orgId], blobs: [path, code] }),
});

useExtensions(
  await Promise.all(Object.entries(EXTENSIONS).map(([name, module]) => extensionOf(name, module))),
);

/** What a request, a job or an agent needs besides its connections, once for each copy of this Worker. */
export const prepareCore = preparing(async () => {
  loadSigningKeys();
  await Promise.all([refuseBypassingRole(), joinJobs()]);
  await syncPluginSecrets();
});
