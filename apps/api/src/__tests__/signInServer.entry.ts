import { once } from 'node:events';
import { createServer } from 'node:http';

/**
 * The sign-in server as a process of its own, as it runs, plus the emails it sent (`signInServer.ts`).
 * It takes its port first and reads its settings after: a port looked up beforehand can be gone by
 * the time it starts.
 */
const server = createServer().listen(0, '127.0.0.1');

await once(server, 'listening');

const address = server.address();

if (address === null || typeof address === 'string') throw new Error('no port');

// By name: passkeys belong to a host, and a bare address is none.
process.env.APP_URL = `http://localhost:${address.port}`;

const { closeDb, configureDb } = await import('@erxes/core-db');
const { default: express } = await import('express');
const { config } = await import('~/config');
const { loggedEmails } = await import('~/modules/email/email');
const { createSignInApp } = await import('~/modules/signInServer/signInApp');

configureDb({ ...config.data, applicationName: 'erxes-core-test-sign-in' });

const app = express();

app.get('/__emails', (_req, res) => {
  res.json(loggedEmails);
});

app.use(createSignInApp());

server.on('request', app);

process.send?.(process.env.APP_URL);

process.once('disconnect', () => {
  void closeDb().finally(() => process.exit());
});
