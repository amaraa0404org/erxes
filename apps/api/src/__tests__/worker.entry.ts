import { connect } from 'cloudflare:sockets';
import { env } from 'cloudflare:workers';

// The tunnel to Postgres exists only on Cloudflare: here the Worker reaches it directly.
Object.assign(env, { POSTGRES: { connect } });

export { Core, default } from '~/worker/index';
