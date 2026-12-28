import { env } from 'cloudflare:workers';
import { z } from 'zod';
import { type TestDeploys, ToldDeploys } from './workerDeployed';

/** Web's Worker in the tests: it hands each request to core's, of the deploy that runs. */

const Service = z.custom<{ fetch: (request: Request) => Promise<Response> }>();

const bound = z.looseObject({ TEST_DEPLOYS: z.coerce.number(), DOORBELL: Service }).parse(env);

const workerOf = (index: number) => Service.parse(bound[`DEPLOY_${index}`]);

/** What goes to the doorbell's Worker, which has an address of its own on Cloudflare. */
const DOORBELL = '/__doorbell';

let deploys: TestDeploys | null = null;

/** Makes it so, once every deploy's Worker knows. */
const tell = async (next: TestDeploys) => {
  const workers = Array.from({ length: bound.TEST_DEPLOYS }, (_, index) => workerOf(index));

  await Promise.all(
    [...workers, bound.DOORBELL].map((worker) =>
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

    if (pathname.startsWith(DOORBELL))
      return bound.DOORBELL.fetch(
        new Request(new URL(pathname.slice(DOORBELL.length), request.url), request),
      );

    if (!deploys) return new Response('nothing is deployed', { status: 503 });

    const { times } = deploys;
    const runs = times.length - 1;
    const asked = times.indexOf(searchParams.get('of') ?? '');
    const answer = await workerOf(asked < 0 ? runs : asked).fetch(request);

    if (answer.headers.has('x-test-deploy')) return answer;

    // The background core names its own deploy, which may be the one before.
    const named = new Response(answer.body, answer);

    named.headers.set('x-test-deploy', times[runs] ?? '');

    return named;
  },
};
