// `pnpm worker:deploy` runs this before it publishes the Worker, which has no startup of its own.
import { pool } from '#/db/client.ts';
import { prepare } from '#/prepare.ts';

await prepare();

await pool.end();
