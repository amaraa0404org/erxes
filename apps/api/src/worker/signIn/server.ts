import { EmailMessage } from 'cloudflare:email';
import { env } from 'cloudflare:workers';
import { configureDb } from '@erxes/core-db';
import { config } from '~/config';
import { setBindings } from '~/lib/platform';
import { loadSigningKeys } from '~/lib/signing';
import { logger } from '~/logger';
import { createSignInApp } from '~/modules/signInServer/signInApp';
import { argon2id } from '../argon2';
import { postgres } from '../tunnel';

/** Where the app listens inside the Worker: only `handleAsNodeRequest` reaches it. */
const PORT = 3400;

const POOL_MAX = 4;

const log = logger.child({ component: 'sign-in server' });

if (!config.signInServer.home) throw new Error('SIGN_IN_FOR is not set');

setBindings({
  argon2id,
  sendMail: ({ from, to, raw }) => env.EMAIL.send(new EmailMessage(from, to, raw)),
});

// Once for every host this process holds: what the app keeps for one, it keeps per host.
createSignInApp().listen(PORT);

const start = () => {
  loadSigningKeys();
  configureDb({
    ...config.data,
    // The tunnel encrypts the way to Postgres.
    ssl: false,
    stream: postgres,
    poolMax: POOL_MAX,
    applicationName: 'erxes-sign-in',
    onIdleError: (error) => log.warn({ err: error }, 'idle database connection failed'),
  });
};

/** What `SignIn` calls, loaded with the server's modules by its first call. */
export const server = { PORT, start };
