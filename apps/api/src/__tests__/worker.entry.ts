import { connect } from 'cloudflare:sockets';
import { env } from 'cloudflare:workers';
import { coreNamed } from '~/worker/cores';
import handler, { Core as DeployedCore } from '~/worker/index';
import { coreOfOrg } from '~/worker/route';

// The tunnel to Postgres exists only on Cloudflare: here the Worker reaches it directly.
Object.assign(env, { POSTGRES: { connect }, POOLER: { connect } });

export class Core extends DeployedCore {
  override fetch(request: Request) {
    if (new URL(request.url).pathname === '/__crash') this.ctx.abort('a test crashed it');

    return super.fetch(request);
  }
}

export default {
  ...handler,
  fetch: async (request: Request) => {
    const { pathname, searchParams } = new URL(request.url);

    if (pathname !== '/__crash') return handler.fetch(request);

    await coreNamed(coreOfOrg(searchParams.get('org') ?? ''))
      .fetch(request)
      .catch(() => undefined);

    return new Response('crashed');
  },
};
