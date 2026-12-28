// Loads nothing: `erxes-live` (apps/api/src/worker/live) is small because of it.

/** What a browser says on its WebSocket now and then, and hears back while the connection is up. */
export const LIVE_PING = 'ping';

export const LIVE_PONG = 'pong';

/**
 * Core closes a WebSocket with this after it said everything, and gives its clock as the reason: the
 * browser opens another one, which any server can go on with. A number nothing between them closes
 * with.
 */
export const LIVE_REOPEN = 4012;

/** Closes one that says anything but `LIVE_PING`. */
export const LIVE_REFUSED = 1008;
