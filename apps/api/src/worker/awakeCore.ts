import { setTimeout as sleep } from 'node:timers/promises';
import { env, waitUntil } from 'cloudflare:workers';
import { awakeUntil } from './awake';
import { askDeploys, servingCore } from './cores';
import { BACKGROUND, type Destination, orgOfCore, publicCore } from './route';

/** How much sooner the call's own core is asked: when both are up, it answers. */
const HEAD_START_MS = 40;

/** How long a core that has started counts as up without being asked again. */
const UP_MS = 60_000;

/** When each core last said that it has started. */
const upAt = new Map<string, number>();

/** How long the word on which cores are held counts. */
const HELD_MS = 5000;

const held = { at: 0, roles: Promise.resolve<string[]>([]) };

/** Whether somebody or something in it keeps the workspace's core awake now. */
const isHeld = async (role: string) => {
  if (Date.now() - held.at > HELD_MS) {
    held.at = Date.now();
    held.roles = askDeploys().then((deploys) => deploys?.held ?? []);
  }

  return (await held.roles).includes(role);
};

/**
 * Whether a person waits for the answer: in a browser, or signed in from an app. Any other call may
 * come from a plugin that does a job of the background core's.
 */
const isPerson = (request: Request, { role, isPlugin }: Destination) =>
  awakeUntil(request) > 0 || (orgOfCore(role) !== null && !isPlugin);

/** Whether its answer goes on for a while. */
const isStream = (request: Request, path: string) =>
  request.headers.get('accept')?.includes('text/event-stream') === true ||
  /\/(?:stream|watch)$/.test(path);

/** Whether an agent may work on it, or somebody chat: that happens in the workspace's own core. */
const isTalk = (path: string) => /^\/core\/v1\/(?:agents|assistant|chat)(?:\/|$)/.test(path);

/** Whether any core may answer it for the workspace's own. */
const isRead = (request: Request, path: string) =>
  request.method === 'GET' || (request.method === 'POST' && path === '/core/v1/start');

/** Has a core start when it sleeps, and answers with one that is up: that, or the background core. */
const firstUp = async (request: Request, role: string) => {
  const deploy = env.VERSION.timestamp;
  const until = awakeUntil(request);
  const own = await servingCore(role, deploy);

  const ownUp = async () => {
    await own.wakeUp(until);
    upAt.set(role, Date.now());

    return own;
  };

  const backgroundUp = async () => {
    await sleep(HEAD_START_MS);

    const background = await servingCore(BACKGROUND, deploy);

    await background.wakeUp(0);

    return background;
  };

  const starting = ownUp();

  // It starts to its end, also when the background core has answered by then.
  waitUntil(starting.catch(() => null));

  // When neither can start, the own one says why.
  return Promise.any([starting, backgroundUp()]).catch(() => own);
};

/**
 * The core that answers a request. A workspace's core sleeps while nobody is there, and takes about
 * two seconds to start: meanwhile the background core, which never sleeps, answers what a person
 * only reads. Everything else waits for the workspace's own. A plugin's server doesn't wake it: a
 * public core answers that, unless the workspace's is awake anyway.
 *
 * No plugin's call reaches the background core, for its answer or anything else. Cloudflare counts
 * that core's next jobs from the newest call it got, and refuses the sixteenth in a chain
 * (`Core.askToListen`): plugins at work on many jobs at once would have it refuse the next ones.
 */
export const awakeCore = async (request: Request, to: Destination) => {
  const { role, isPlugin } = to;
  const deploy = env.VERSION.timestamp;
  const path = new URL(request.url).pathname;

  // A core that passed a stream on would stay awake for as long as the stream is open.
  if (isStream(request, path) || isTalk(path)) return servingCore(role, deploy);

  const answers = isPlugin && !(await isHeld(role)) ? publicCore(role) : role;
  const isKnownUp = Date.now() - (upAt.get(answers) ?? 0) < UP_MS;

  if (!isPerson(request, to) || isKnownUp || (orgOfCore(answers) && !isRead(request, path)))
    return servingCore(answers, deploy);

  return firstUp(request, answers);
};
