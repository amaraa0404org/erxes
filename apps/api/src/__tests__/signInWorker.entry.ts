import { connect } from 'cloudflare:sockets';
import { env } from 'cloudflare:workers';
import handler from '~/worker/signIn/index';

// The tunnel to Postgres exists only on Cloudflare: here the Worker reaches it directly.
Object.assign(env, { POSTGRES: { connect } });

export { SignIn } from '~/worker/signIn/index';

export default handler;
