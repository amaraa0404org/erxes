/**
 * What was read, kept for `ms`. It keeps what a read ended with and never its promise: on Workers a
 * read ends with the request that began it, and another one waiting for it would wait for ever. So
 * two that ask at once both read.
 */
export const keptFor = <T>(ms = Infinity) => {
  const values = new Map<string, { value: T; until: number }>();
  /** How often something was forgotten: a read that began before is not kept. */
  let forgotten = 0;

  const get = (key: string) => {
    const found = values.get(key);

    return found && found.until > Date.now() ? found : undefined;
  };

  const set = (key: string, value: T, keepMs = ms) => {
    values.set(key, { value, until: Date.now() + keepMs });
  };

  return {
    get,
    set,
    /** The value kept under `key`, else what `read` answers. A read that fails is not kept. */
    read: async (key: string, read: () => Promise<T>) => {
      const found = get(key);

      if (found) return found.value;

      const before = forgotten;
      const value = await read();

      if (forgotten === before) set(key, value);

      return value;
    },
    clear: () => {
      forgotten += 1;
      values.clear();
    },
  };
};
