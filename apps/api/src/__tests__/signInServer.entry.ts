import { closeDb, configureDb } from '@erxes/core-db';
import express from 'express';
import { once } from 'node:events';
import { config } from '~/config';
import { loggedEmails } from '~/modules/email/email';
import { createSignInApp } from '~/modules/signInServer/signInApp';

/** The sign-in server as a process of its own, as it runs, plus the emails it sent (`signInServer.ts`). */
configureDb({ ...config.data, applicationName: 'erxes-core-test-sign-in' });

const app = express();

app.get('/__emails', (_req, res) => {
  res.json(loggedEmails);
});

app.use(createSignInApp());

const server = app.listen(config.port, '127.0.0.1');

await once(server, 'listening');

process.send?.('ready');

process.once('disconnect', () => {
  void closeDb().finally(() => process.exit());
});
