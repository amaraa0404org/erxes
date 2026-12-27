import { connect } from 'cloudflare:sockets';
import { env } from 'cloudflare:workers';
import handler, { SignIn as DeployedSignIn } from '~/worker/signIn/index';

// The tunnel to Postgres exists only on Cloudflare: here the Worker reaches it directly.
Object.assign(env, { POSTGRES: { connect } });

export class SignIn extends DeployedSignIn {
  private readonly id = crypto.randomUUID();

  override async fetch(request: Request) {
    const answer = await super.fetch(request);
    const named = new Response(answer.body, answer);

    named.headers.set('x-test-server', this.id);

    return named;
  }
}

export default handler;
