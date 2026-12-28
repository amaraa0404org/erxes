/** Counts the servers that ran in this process. */
const servers = { started: 0 };

/**
 * Said as a server starts, before it opens anything. In Node one process is one server. On Workers
 * the background Durable Object is one (`src/worker/core.ts`), and it may start again in the
 * process it ran in before, where it can neither use nor close what it had open.
 */
export const newServer = () => {
  servers.started += 1;
};

/**
 * What the server that runs here keeps open or counts, made when first asked for. A Worker's
 * request may not use it: another request or a Durable Object made it.
 */
export const serverState = <T>(create: () => T) => {
  let made: { value: T; by: number } | null = null;

  return () => {
    if (made?.by !== servers.started) made = { value: create(), by: servers.started };

    return made.value;
  };
};
