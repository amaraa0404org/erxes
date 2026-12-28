import { z } from 'zod';

/**
 * What erxes and a plugin's closed frame say to each other. erxes hands the frame a port when it
 * has loaded; everything goes through that port, so no other window can speak in between. The
 * frame can ask for its own plugin's token, never erxes', and nothing here acts in erxes for the
 * member. The plugin's side is the hosted plugin SDK's: change both together.
 */
export const HELLO = 'erxes:hello';

export interface FrameContext {
  /** The page to show: a `path` of the manifest's `frame.pages`. */
  page: string;
  theme: 'light' | 'dark';
  language: string;
  /** The workspace's own, for the times it shows. */
  timezone: string;
  /**
   * On a page that `follows` the top bar's branch: the picked one and the ones under it. Left
   * out for all branches.
   */
  branchIds?: string[];
}

/** A 5-minute token for this plugin in this workspace, which works nowhere else. */
export interface FrameSession {
  token: string;
  expiresAt: string;
}

export type ToFrame =
  | { type: 'context'; context: FrameContext }
  | { type: 'session'; id: number; session: FrameSession | null };

const MAX_TOAST = 200;

/** What a frame says: it comes from a stranger, so anything else is dropped. */
export const FromFrame = z.discriminatedUnion('type', [
  // Its page shows only now: a frame may open it some time after it has loaded itself.
  z.object({ type: z.literal('opened') }),
  z.object({ type: z.literal('session'), id: z.number() }),
  z.object({ type: z.literal('navigate'), page: z.string() }),
  // Whether its page keeps to the top bar's branch, each time that changes.
  z.object({ type: z.literal('follows'), branch: z.boolean() }),
  z.object({
    type: z.literal('toast'),
    tone: z
      .unknown()
      .optional()
      .transform((tone) => (tone === 'error' ? 'error' : 'success')),
    text: z.string().transform((text) => text.slice(0, MAX_TOAST)),
  }),
]);

/** Hands the frame its port, and hears what comes through it until the port is closed. */
export const handPort = (
  frame: Window,
  hear: (messagePort: MessagePort, data: unknown) => void,
): MessagePort => {
  const { port1, port2 } = new MessageChannel();

  port1.addEventListener('message', ({ data }: MessageEvent<unknown>) => hear(port1, data));
  port1.start();
  // A sandboxed frame has no origin to name; the port goes to this one window only.
  frame.postMessage(HELLO, '*', [port2]);

  return port1;
};
