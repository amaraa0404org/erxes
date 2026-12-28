import { EmailMessage } from 'cloudflare:email';
import { env, waitUntil } from 'cloudflare:workers';
import { config } from '~/config';
import { setBindings } from '~/lib/platform';
import { refuseBypassingRole } from '~/lib/runtimeRole';
import { loadSigningKeys } from '~/lib/signing';
import { createSignInApp } from '~/modules/signInServer/signInApp';
import { argon2id } from '../argon2';
import { preparing } from '../requests';
import { serveApp } from '../serveApp';
import { requestDb } from '../tunnel';

/** Where the app listens inside the Worker: only the Worker reaches it. */
const PORT = 3400;

if (!config.signInServer.home) throw new Error('SIGN_IN_FOR is not set');

setBindings({
  argon2id,
  sendMail: ({ from, to, raw }) => env.EMAIL.send(new EmailMessage(from, to, raw)),
  waitUntil,
});

/** The app the Worker answers with, loaded with its modules by the first request. */
export const app = serveApp({
  server: createSignInApp().listen(PORT),
  port: PORT,
  database: () => requestDb('erxes-sign-in'),
  prepare: preparing(async () => {
    loadSigningKeys();
    await refuseBypassingRole();
  }),
});
