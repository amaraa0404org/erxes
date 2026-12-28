import { setTimeout as sleep } from 'node:timers/promises';
import { env } from 'cloudflare:workers';

/** The core that runs what outlives a request: jobs, schedules, live updates, agents. */
export const BACKGROUND = 'background';

/** Between a core's deploy and its role in its name. */
const SEPARATOR = '/';

/**
 * The longest a call waits to hear which deploys there are. The object that knows may be asleep, and
 * starts on the new code right after a deploy; the new core, the other choice, takes longer.
 */
const ASK_MS = 1500;

/** What a core's name says: the deploy it is of and its role. */
export const readName = (name = '') => {
  const at = name.indexOf(SEPARATOR);

  return at < 0
    ? { deploy: null, role: name }
    : { deploy: name.slice(0, at), role: name.slice(at + SEPARATOR.length) };
};

/** Cloudflare starts an object near its first caller unless told where: near Postgres. */
export const objectNamed = (name: string) =>
  env.CORE.getByName(name, env.CORE_LOCATION ? { locationHint: env.CORE_LOCATION } : {});

/** The name of a deploy's background core, which its agents' leases carry. */
export const backgroundName = (deploy = env.VERSION.timestamp) =>
  `${deploy}${SEPARATOR}${BACKGROUND}`;

/** The object that knows which deploy runs (`announce`). */
export const deploysCore = () => objectNamed('deploys');

/** Which deploys there are; null when nobody says so in time. */
const askDeploys = () =>
  Promise.race([
    deploysCore()
      .deploys()
      .catch(() => null),
    sleep(ASK_MS, null),
  ]);

/** Whether this deploy's background core has taken over: from then on it is called unasked. */
let hasRun = false;

/**
 * The background core to call. Right after a deploy, and while the new one can't start, that is the
 * one of the deploy before, which goes on until the new one has taken over. Nobody waits for that.
 */
export const backgroundCore = async () => {
  const own = objectNamed(backgroundName());

  if (hasRun) return own;

  const deploys = await askDeploys();

  hasRun =
    deploys !== null &&
    deploys.newest !== null &&
    Date.parse(env.VERSION.timestamp) <= Date.parse(deploys.newest);

  // Nobody knows another one: this one starts, and answers once it has.
  if (hasRun || !deploys?.running) return own;

  own.prepare().catch(() => null);

  const before = objectNamed(backgroundName(deploys.running));

  return (await before.isUp().catch(() => false)) ? before : own;
};
