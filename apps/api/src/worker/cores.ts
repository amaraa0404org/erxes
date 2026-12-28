import { setTimeout as sleep } from 'node:timers/promises';
import { env } from 'cloudflare:workers';
import { type Host, perHost, runInHost } from '@erxes/core-db/host';
import { SETTLE_MS } from './deploys';
import { publicCore } from './route';

/** Between a core's deploy and its role in its name. */
const SEPARATOR = '/';

/**
 * The longest a call waits to hear which deploys there are. The object that knows may be asleep, and
 * starts on the new code right after a deploy; the new core, the other choice, takes longer.
 */
const ASK_MS = 1500;

/** The longest a call waits to hear how far the new core is. */
const PREPARE_MS = 300;

/** The longest `/core/health` waits for that: nobody waits for its answer. */
const HEALTH_MS = 5000;

/** The core that asks: its whole name, and the deploy its code is of, whose cores it calls. */
const own = perHost(() => ({ name: '', deploy: env.VERSION.timestamp }));

/** The state one core keeps (`perHost`). */
export const hostOf = (name: string, deploy: string): Host => {
  const host = { name };

  runInHost(host, () => own.set({ name, deploy }));

  return host;
};

export const ownName = () => own.get().name;

/** What a core's name says: the deploy it is of and its role (`coreFor`). */
export const readName = (name = '') => {
  const at = name.indexOf(SEPARATOR);

  return at < 0
    ? { deploy: null, role: name }
    : { deploy: name.slice(0, at), role: name.slice(at + SEPARATOR.length) };
};

/** Cloudflare starts an object near its first caller unless told where: near Postgres. */
export const objectNamed = (name: string) =>
  env.CORE.getByName(name, env.CORE_LOCATION ? { locationHint: env.CORE_LOCATION } : {});

/** The core with this role (`coreFor`) of a deploy: every deploy has its own. */
export const coreNamed = (role: string, deploy = own.get().deploy) =>
  objectNamed(`${deploy}${SEPARATOR}${role}`);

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

/** Answers whether a deploy ran, now or before; null while nobody says so. */
export const whetherRun = (deploy: string) => {
  let hasRun: boolean | null = null;

  return async () => {
    if (hasRun) return true;

    const deploys = await askDeploys();

    if (deploys)
      hasRun = deploys.newest !== null && Date.parse(deploy) <= Date.parse(deploys.newest);

    return hasRun;
  };
};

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

/** Starts a deploy's core, and answers how far it is: `starting` when it doesn't say so in time. */
const prepare = (role: string, deploy: string, longest: number) =>
  Promise.race([
    coreNamed(role, deploy)
      .prepare()
      .catch(() => 'other-code' as const),
    sleep(longest, 'starting' as const),
  ]);

/** Whether a deploy answers people's calls: one of its public cores is ready. Starts that one. */
export const answersCalls = async (deploy: string) => {
  const role = publicCore('');
  const state = await prepare(role, deploy, HEALTH_MS);

  if (state === 'other-code')
    coreNamed(role, deploy)
      .startAnew()
      .catch(() => null);

  return state === 'ready';
};

/**
 * The core to call for a role. Right after a deploy that is the one of the deploy before, until
 * the new one has started, on the new code, and its deploy runs: nobody waits for it, and what the
 * old one began it finishes. Later the new one is called without asking anything first.
 */
export const servingCore = async (role: string, deploy = own.get().deploy) => {
  // Asked for each time: one whose core stopped since fails every call.
  const core = () => coreNamed(role, deploy);
  const key = `${deploy}${SEPARATOR}${role}`;

  if (ready.has(key) || isSettled(deploy)) return core();

  const [state, before] = await Promise.all([
    prepare(role, deploy, PREPARE_MS),
    deployBefore(deploy),
  ]);

  if (state === 'ready') ready.add(key);

  if (state === 'ready') return core();

  // Nobody knows another one: this one answers, on whichever code it is.
  if (!before) {
    if (state === 'other-code')
      await core()
        .expectCall()
        .catch(() => null);

    return core();
  }

  const old = () => coreNamed(role, before);

  // Neither has started, so this call waits for one: the new one.
  if (
    state === 'starting' &&
    !(await old()
      .isUp()
      .catch(() => false))
  )
    return core();

  // No call goes to the new one now, so it may stop.
  if (state === 'other-code')
    core()
      .startAnew()
      .catch(() => null);

  return old();
};
