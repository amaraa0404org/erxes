/**
 * How many reads a plugin's UI sends as one request, and the most its API takes. They share the
 * request's connections to Postgres, so a few stay free for a read that needs a second.
 */
export const READS_TOGETHER = 4;

/** Where the UI sends them, beside the procedures. */
export const TOGETHER_PATH = '/__batch__';

/** The UI's name for the API's RPC routes, which the API may serve anywhere. */
export const RPC_PATH = '/rpc';
