import { holdRequestPool } from '@erxes/core-db';
import { bindings } from './platform';

/** The request's database connections stay open for the work, and end with it if it ends last. */
const withConnections = async (work: Promise<unknown>) => {
  const letGo = holdRequestPool();

  try {
    await work;
  } finally {
    await letGo();
  }
};

/**
 * Takes work a request began and doesn't wait for, which logs its own failure. A Worker would drop
 * it with the answer: told of it, it goes on for up to 30 seconds.
 */
export const afterAnswer = (work: Promise<unknown>) => {
  bindings().waitUntil?.(withConnections(work));
};
