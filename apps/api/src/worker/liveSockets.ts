import { env, waitUntil } from 'cloudflare:workers';
import { ID_HEADER, RUN_HEADER } from '~/live/room';
import { askDeploys, coreNamed } from './cores';
import { BACKGROUND, coreFor, type Secrets } from './route';

const STREAMS = new Set(['/core/v1/stream', '/core/v1/personal/stream']);

/** Whether a browser opens a WebSocket for live updates (`openLive`). */
export const isLive = (request: Request) =>
  request.headers.get('upgrade')?.toLowerCase() === 'websocket' &&
  STREAMS.has(new URL(request.url).pathname);

/** The object that holds the WebSockets a background core serves for one core's callers. */
export const roomNamed = (name: string) =>
  env.LIVE.getByName(name, env.CORE_LOCATION ? { locationHint: env.CORE_LOCATION } : {});

/**
 * Opens a browser's live updates. The background core, which always runs, says whether it may
 * listen, and serves it: no organisation's core starts or stays awake for it.
 */
export const openLive = async (request: Request, secrets: Secrets) => {
  const [role, deploys] = await Promise.all([coreFor(request, secrets), askDeploys()]);
  const deploy = deploys?.running ?? env.VERSION.timestamp;
  const background = coreNamed(BACKGROUND, deploy);
  const room = `${deploy}/${role}`;
  const id = crypto.randomUUID();
  const headers = new Headers(request.headers);

  headers.delete('upgrade');

  const answer = await background.admitLive(new Request(request.url, { headers }), room, id);

  if (answer.status !== 204) return answer;

  const run = answer.headers.get(RUN_HEADER) ?? '';

  const { webSocket } = await roomNamed(room).fetch(
    new Request('https://live', {
      headers: { upgrade: 'websocket', [ID_HEADER]: id, [RUN_HEADER]: run },
    }),
  );

  waitUntil(background.beginLive(room, id));

  const told = new Headers(answer.headers);

  told.delete(RUN_HEADER);

  const upgrade: UpgradeInit = { status: 101, webSocket, headers: told };

  return new Response(null, upgrade);
};
