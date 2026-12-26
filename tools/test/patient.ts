import { vi } from 'vite-plus/test';
import { PATIENCE_MS } from './patience';

// `vi.waitFor` gives up after 1 s, and vitest has no setting for it, as it has for `expect.poll`.
const { waitFor } = vi;

vi.waitFor = (callback, options) =>
  waitFor(callback, typeof options === 'number' ? options : { timeout: PATIENCE_MS, ...options });
