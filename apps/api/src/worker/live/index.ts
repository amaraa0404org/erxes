export { Live } from './live';

/** Browsers' WebSockets reach it through core's Worker, which is bound to it: it has no address. */
export default {
  fetch: () => new Response(null, { status: 404 }),
};
