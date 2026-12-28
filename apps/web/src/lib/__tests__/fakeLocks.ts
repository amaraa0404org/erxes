/** Web Locks stand-in: one holder per name, waiting requests in order, abortable. */
export const fakeLocks = () => {
  const queues = new Map<string, { grant: () => void; signal?: AbortSignal }[]>();
  const held = new Set<string>();

  const next = (name: string) => {
    const queue = queues.get(name) ?? [];

    while (!held.has(name)) {
      const waiter = queue.shift();

      if (!waiter) return;

      if (waiter.signal?.aborted) continue;

      waiter.grant();
    }
  };

  return {
    request(name: string, options: { signal?: AbortSignal }, callback: () => Promise<void>) {
      return new Promise<void>((resolve, reject) => {
        const grant = () => {
          held.add(name);
          void callback().finally(() => {
            held.delete(name);
            resolve();
            next(name);
          });
        };

        options.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        queues.set(name, [...(queues.get(name) ?? []), { grant, signal: options.signal }]);
        next(name);
      });
    },
  };
};
