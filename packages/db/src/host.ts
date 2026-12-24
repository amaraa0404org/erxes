import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * One running core. In Node it is the process. On Cloudflare Workers it is one Durable Object, and
 * several share a process and its module variables, but none may use a connection, timer or promise
 * another made. So what core keeps between requests (its pool, its job queue, the conversations it
 * runs) is kept per host, never in a module variable.
 */
export interface Host {
  /** For the log. */
  readonly name: string;
}

const hosts = new AsyncLocalStorage<Host>();

const processHost: Host = { name: 'process' };

const currentHost = () => hosts.getStore() ?? processHost;

/** Runs `fn`, and all it starts, as `host`. */
export const runInHost = <T>(host: Host, fn: () => T): T => hosts.run(host, fn);

/** A value each host has its own of, made by `create` the first time the host asks for it. */
export const perHost = <T>(create: () => T) => {
  const values = new WeakMap<Host, { value: T }>();

  const set = <V extends T>(value: V) => {
    values.set(currentHost(), { value });

    return value;
  };

  return {
    get: () => {
      const kept = values.get(currentHost());

      return kept ? kept.value : set(create());
    },
    set,
    /** Forgets the value: the next `get` makes a new one. */
    clear: () => {
      values.delete(currentHost());
    },
  };
};
