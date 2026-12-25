import { AsyncLocalStorage } from 'node:async_hooks';
import type { AnswerOf, ThreadEnd, WorkerJob } from './thread';
import type { WorkerName } from './workers';

/** Core's side of one job: takes what the worker sent and resolves to core's reply, if any. */
export type TakeMessage = (message: unknown) => Promise<unknown>;

/** One job's runner in the compute Worker (`./worker.ts`), as core's binding reaches it. */
export interface ComputeRunner {
  /** Runs the worker to its end; rejects when it breaks or runs past its CPU time. */
  run: (worker: WorkerName, data: unknown, take: TakeMessage) => Promise<void>;
  /** Ends the runner and what it still runs. */
  stop: () => Promise<void>;
}

/** Runs a worker in the compute Worker, as `runThread` runs it here. */
export const runBound = <T>(
  runner: ComputeRunner,
  worker: WorkerName,
  { data, signal }: WorkerJob,
  answerOf: AnswerOf<T>,
) =>
  new Promise<ThreadEnd<T>>((resolve) => {
    if (signal.aborted) {
      resolve({ ended: 'aborted' });

      return;
    }

    const finish = (end: ThreadEnd<T>) => {
      signal.removeEventListener('abort', abort);
      resolve(end);
    };

    const abort = () => {
      finish({ ended: 'aborted' });
      // It ends the runner under this very call, so the call itself fails.
      runner.stop().catch(() => undefined);
    };

    // The runner calls back from outside this call: without it, core wouldn't know which core it is.
    const inThisCall = AsyncLocalStorage.snapshot();

    const take: TakeMessage = (message) =>
      new Promise((reply) => {
        if (signal.aborted) return;

        const answer = inThisCall(() => answerOf(message, reply));

        if (answer === undefined) return;

        finish({ ended: 'answer', answer });
        reply(undefined);
      });

    signal.addEventListener('abort', abort, { once: true });
    runner.run(worker, data, take).then(
      () => finish({ ended: 'failed', error: new Error('The worker ended without an answer') }),
      (error: unknown) => finish({ ended: 'failed', error }),
    );
  });
