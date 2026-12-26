import { setTimeout as sleep } from 'node:timers/promises';
import { env, waitUntil } from 'cloudflare:workers';
import { type Host, perHost, runInHost } from '@erxes/core-db/host';
import { SETTLE_MS } from './deploys';

/** Between the parts of a core's name. */
export const SEPARATOR = '/';

/** The longest a call waits to hear which deploys there are. */
const ASK_MS = 500;

/** The core that asks: its whole name, and the deploy its code is of, whose cores it calls. */
const own = perHost(() => ({ name: '', deploy: env.VERSION.timestamp }));

/** The state one core keeps (`perHost`). */
export const hostOf = (name: string, deploy: string): Host => {
  const host = { name };

  runInHost(host, () => own.set({ name, deploy }));

  return host;
};

export const ownName = () => own.get().name;

/**
 * What a core's name says: the deploy it is of, its role (`coreFor`), and whether it is a spare
 * (`findNearest`).
 */
export const readName = (name = '') => {
  const [first = '', role, spare] = name.split(SEPARATOR);

  return role === undefined
    ? { deploy: null, role: first, isSpare: false }
    : { deploy: first, role, isSpare: spare !== undefined };
};

/** Cloudflare starts an object near its first caller unless told a region: that of Postgres. */
export const objectNamed = (name: string) =>
  env.CORE.getByName(name, env.CORE_LOCATION ? { locationHint: env.CORE_LOCATION } : {});

/** The object that knows which one has this role in a deploy (`Core.place`): itself or a spare. */
const homeOf = (role: string, deploy: string) => `${deploy}${SEPARATOR}${role}`;

/** What the homes said: that never changes. */
const places = new Map<string, string>();

/** The core with this role (`coreFor`) of a deploy: every deploy has its own. */
export const coreNamed = async (role: string, deploy = own.get().deploy) => {
  const home = homeOf(role, deploy);
  const place = places.get(home) ?? (await objectNamed(home).place());

  places.set(home, place);

  return objectNamed(place);
};

/** The object that knows which deploy runs (`announce`). */
export const deploysCore = () => objectNamed('deploys');

/** Which deploys there are; null when nobody says so in time. */
export const askDeploys = () =>
  Promise.race([
    deploysCore()
      .deploys()
      .catch(() => null),
    sleep(ASK_MS, null),
  ]);

/** Whether Cloudflare starts every core on this deploy's code by now. */
export const isSettled = (deploy: string) => Date.now() - Date.parse(deploy) > SETTLE_MS;

/** The new cores seen ready, and the deploy before each: neither changes any more. */
const ready = new Set<string>();

const previous = new Map<string, string>();

/** The deploy that ran before this one, or runs on while this one can't; null when unknown. */
export const deployBefore = async (deploy: string) => {
  const known = previous.get(deploy);

  if (known) return known;

  const deploys = await askDeploys();
  const found = deploys?.running === deploy ? deploys.before : deploys?.running;

  if (found) previous.set(deploy, found);

  return found ?? null;
};

/**
 * The core to call for a role. Right after a deploy that is the one of the deploy before, until
 * the new one has started, on the new code, and its deploy runs: nobody waits for it, and what the
 * old one began it finishes. Later the new one is called without asking anything first.
 */
export const servingCore = async (role: string, deploy = own.get().deploy) => {
  // Asked for each time: one whose core stopped since fails every call.
  const core = () => coreNamed(role, deploy);
  const key = homeOf(role, deploy);

  if (ready.has(key) || isSettled(deploy)) return core();

  const [state, before] = await Promise.all([
    core()
      .then((called) => called.prepare())
      .catch(() => 'other-code' as const),
    deployBefore(deploy),
  ]);

  if (state === 'ready') ready.add(key);

  if (state === 'ready') return core();

  // Nobody knows another one: this one answers, on whichever code it is.
  if (!before) {
    if (state === 'other-code')
      await core()
        .then((called) => called.expectCall())
        .catch(() => null);

    return core();
  }

  const old = () => coreNamed(role, before);

  // Neither has started, so this call waits for one: the new one.
  if (
    state === 'starting' &&
    !(await old()
      .then((called) => called.isUp())
      .catch(() => false))
  )
    return core();

  // No call goes to the new one now, so it may stop.
  if (state === 'other-code')
    core()
      .then((called) => called.startAnew())
      .catch(() => null);

  return old();
};

/**
 * `servingCore` for a request. When nobody said yet where that core is, the request doesn't wait
 * to hear it: its home passes it on.
 */
export const answeringCore = async (role: string, deploy: string) => {
  const home = homeOf(role, deploy);
  const serving = servingCore(role, deploy);

  if (places.has(home) || !isSettled(deploy)) return serving;

  waitUntil(serving.catch(() => null));

  return objectNamed(home);
};
