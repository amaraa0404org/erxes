import { resolve } from 'node:path';

/** How long a test waits for something to show. */
export const PATIENCE_MS = 20_000;

/**
 * A machine that also runs other suites takes many times longer to load the app than vitest's
 * own limits allow. What never comes still fails, later.
 */
export const patient = {
  testTimeout: 30_000,
  hookTimeout: 60_000,
  expect: { poll: { timeout: PATIENCE_MS } },
  setupFiles: [resolve(import.meta.dirname, 'patient.ts')],
};
