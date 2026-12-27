import { lazyNamed, LoadingBoundary, Spinner } from 'erxes-ui';
import { useState } from 'react';
import { CrashBoundary } from '~/components/CrashBoundary';
import { i18n } from '~/i18n';
import { FLOATING_PANEL_LOADING_CLASS } from '~/modules/assistant/panelFrame';
import { useChatShown } from './chatState';
import { SectionJump } from './sectionJump';

// Chat's words load beside its code: its system lines and setup steps are keys, not English. The
// assistant's come too, for picking a part of the page.
const ChatDock = lazyNamed(async () => {
  const [dock] = await Promise.all([
    import('./ChatDock'),
    i18n.loadNamespaces(['chat', 'assistant']),
  ]);

  return dock;
}, 'ChatDock');

const CallHost = lazyNamed(async () => {
  const [host] = await Promise.all([import('./calls/CallHost'), i18n.loadNamespaces('chat')]);

  return host;
}, 'CallHost');

/**
 * Chat's panel over every page, loaded the first time it opens and kept while it is closed; calls,
 * which ring wherever the member is; and the part of a page opened from chat, found once its page
 * draws it.
 */
export const ChatHost = () => (
  <>
    <SectionJump />
    <ChatPanel />
    <CrashBoundary scope="page">
      <LoadingBoundary fallback={null}>
        <CallHost />
      </LoadingBoundary>
    </CrashBoundary>
  </>
);

const ChatPanel = () => {
  const open = useChatShown();
  const [loaded, setLoaded] = useState(open);

  if (open && !loaded) setLoaded(true);

  if (!loaded) return null;

  return (
    <CrashBoundary scope="page">
      <LoadingBoundary
        fallback={
          open && (
            <div className={FLOATING_PANEL_LOADING_CLASS}>
              <Spinner />
            </div>
          )
        }
      >
        <ChatDock open={open} />
      </LoadingBoundary>
    </CrashBoundary>
  );
};
