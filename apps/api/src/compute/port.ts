import { parentPort, workerData } from 'node:worker_threads';

/** How a worker talks to core, wherever it runs: its job, what it sends, and core's replies. */
export interface Port {
  data: unknown;
  send: (message: unknown) => void;
  onReply: (listener: (message: unknown) => void) => void;
}

/** A worker: it sends its answer through `port`, and settles once it is done. */
export type WorkerProgram = (port: Port) => Promise<void>;

/** Runs `program` when its module was loaded as a thread; imported, it does nothing. */
export const serveThread = (program: WorkerProgram) => {
  const port = parentPort;

  if (!port) return;

  void program({
    data: workerData,
    send: (message) => port.postMessage(message, []),
    onReply: (listener) => {
      port.on('message', listener);
    },
  });
};
