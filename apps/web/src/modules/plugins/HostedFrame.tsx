import { useEffect, useRef, useState } from 'react';
import {
  type FrameContext,
  type FrameSession,
  FromFrame,
  handPort,
  type ToFrame,
} from './hostedFrameMessages';

/** A page that goes on to another this soon did so by itself, faster than anyone clicks. */
const AT_ONCE_MS = 500;

interface HostedFrameProps {
  /** The plugin's name in the reader's language, for screen readers. */
  title: string;
  /** The manifest's `frame.url`. */
  src: string;
  context: FrameContext;
  /** The pages it may go to. */
  pages: string[];
  /** Core's 5-minute token for this plugin, never the member's own session. */
  getSession: () => Promise<FrameSession>;
  /** `atOnce`: the page only sends on to this one, so it is no page to go back to. */
  onNavigate: (page: string, atOnce: boolean) => void;
  /** Its page keeps to the top bar's branch, or no longer. */
  onFollow: (branch: boolean) => void;
  onToast: (toast: { tone: 'success' | 'error'; text: string }) => void;
  /** The frame opened another page than the plugin's, and was closed. */
  onLeft: () => void;
}

/**
 * A plugin's screen, closed off: the sandbox gives it no origin, so it reaches neither erxes'
 * page, cookies nor storage, and erxes hears it only through the port it was handed.
 */
export const HostedFrame = (props: HostedFrameProps) => {
  const { title, src, context } = props;
  // As text, so a branch that says the same isn't sent again.
  const said = JSON.stringify(context);
  const frame = useRef<HTMLIFrameElement>(null);
  const port = useRef<MessagePort | null>(null);
  const loads = useRef(0);
  const opened = useRef({ page: context.page, at: 0 });
  const latest = useRef(props);
  const [left, setLeft] = useState(false);

  useEffect(() => {
    latest.current = props;
  });

  useEffect(() => {
    const now = latest.current.context;

    if (said !== JSON.stringify(now)) return;

    if (now.page !== opened.current.page)
      opened.current = { page: now.page, at: performance.now() };

    port.current?.postMessage({ type: 'context', context: now } satisfies ToFrame);
  }, [said]);

  useEffect(() => () => port.current?.close(), []);

  const answerSession = async (messagePort: MessagePort, id: number) => {
    const session = await latest.current.getSession().catch(() => null);

    messagePort.postMessage({ type: 'session', id, session } satisfies ToFrame);
  };

  const hear = (messagePort: MessagePort, data: unknown) => {
    const { data: message } = FromFrame.safeParse(data);
    const now = latest.current;

    if (message?.type === 'opened') opened.current.at = performance.now();

    if (message?.type === 'navigate' && now.pages.includes(message.page))
      now.onNavigate(message.page, performance.now() - opened.current.at < AT_ONCE_MS);

    if (message?.type === 'follows') now.onFollow(message.branch);

    if (message?.type === 'toast') now.onToast({ tone: message.tone, text: message.text });

    if (message?.type === 'session') void answerSession(messagePort, message.id);
  };

  const loaded = () => {
    loads.current += 1;
    port.current?.close();
    port.current = null;

    // A second page in the same frame isn't the plugin any more: it gets no port, and goes.
    if (loads.current > 1) {
      setLeft(true);
      latest.current.onLeft();

      return;
    }

    const shown = frame.current?.contentWindow;

    if (!shown) return;

    opened.current = { page: latest.current.context.page, at: performance.now() };
    port.current = handPort(shown, hear);
    port.current.postMessage({
      type: 'context',
      context: latest.current.context,
    } satisfies ToFrame);
  };

  if (left) return null;

  return (
    <iframe
      ref={frame}
      title={title}
      src={src}
      onLoad={loaded}
      sandbox="allow-scripts allow-forms"
      allow="camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; payment 'none'"
      referrerPolicy="no-referrer"
      className="block size-full border-0"
    />
  );
};
