import { env } from 'cloudflare:workers';
import { z } from 'zod';
import { type TestDeploys, ToldDeploys } from './workerDeployed';

/** Web's Worker in the tests: it hands each request to core's, of the deploy that runs. */

const Service = z.custom<{ fetch: (request: Request) => Promise<Response> }>();

const bound = z
  .looseObject({
    TEST_DEPLOYS: z.coerce.number(),
    DOORBELL: Service,
    LIVE: Service,
    DISCORD: Service.optional(),
  })
  .parse(env);

const workerOf = (index: number) => Service.parse(bound[`DEPLOY_${index}`]);

/** What goes to the Workers that web's isn't bound to on Cloudflare. */
const BEHIND = new Map([
  ['/__doorbell', bound.DOORBELL],
  ['/__live', bound.LIVE],
  ['/__discord', bound.DISCORD],
]);

let deploys: TestDeploys | null = null;

/** Makes it so, once every deploy's Worker knows. */
const tell = async (next: TestDeploys) => {
  const workers = Array.from({ length: bound.TEST_DEPLOYS }, (_, index) => workerOf(index));

  await Promise.all(
    [...workers, bound.DOORBELL, ...(bound.DISCORD ? [bound.DISCORD] : [])].map((worker) =>
      worker.fetch(
        new Request('https://core/__deploys', { method: 'POST', body: JSON.stringify(next) }),
      ),
    ),
  );
  deploys = next;

  return new Response('told');
};

export default {
  fetch: async (request: Request) => {
    const { pathname, searchParams } = new URL(request.url);

    if (pathname === '/__deploys') return tell(ToldDeploys.parse(await request.json()));

    const [prefix = ''] = pathname.match(/^\/__[a-z]+(?=\/)/) ?? [];
    const behind = BEHIND.get(prefix);

    if (behind) {
      const to = new URL(request.url);

      to.pathname = pathname.slice(prefix.length);

      return behind.fetch(new Request(to, request));
    }

    if (!deploys) return new Response('nothing is deployed', { status: 503 });

    const { times } = deploys;
    const asked = times.indexOf(searchParams.get('of') ?? '');

    // As web's own Worker: core hears when the browser leaves.
    return workerOf(asked < 0 ? times.length - 1 : asked).fetch(
      new Request(request, { signal: request.signal }),
    );
  },
};
