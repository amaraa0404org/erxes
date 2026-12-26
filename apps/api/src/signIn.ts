import { closeDb, configureDb } from '@erxes/core-db';
import { config } from '~/config';
import { useExtensions } from '~/extensions/extensions';
import { loadExtensions } from '~/extensions/loadExtensions';
import { loadSigningKeys } from '~/lib/signing';
import { logger } from '~/logger';
import { createSignInApp } from '~/modules/signInServer/signInApp';

/** The sign-in server in Node, for development; `worker/signIn.ts` is it on Cloudflare Workers. */

const log = logger.child({ component: 'sign-in server' });

if (!config.signInServer.home) throw new Error('Set SIGN_IN_FOR to the erxes people sign in to');

loadSigningKeys();

useExtensions(await loadExtensions(config.extensions));

configureDb({ ...config.data, applicationName: 'erxes-sign-in' });

const server = createSignInApp().listen({ port: config.port, host: config.bindHost }, () => {
  log.info({ port: config.port }, 'sign-in server ready');
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close();
    server.closeAllConnections();
    void closeDb().finally(() => process.exit());
  });
}
