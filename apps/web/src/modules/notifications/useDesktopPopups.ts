import type { PersonalNotification } from '@erxes/core-contract';
import { isInFront, scopeCoreAddress } from '@erxes/core-contract/client';
import { readImage } from 'erxes-ui';
import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { readingReply } from '~/modules/assistant/useSeenReply';
import { useChatInFront } from '~/modules/chat/chatState';
import { announceFront, isAnotherInFront } from './frontTab';
import { CORE_INBOX } from './memberFeed';
import { useNotificationText } from './notificationText';
import type { Arrival } from './arrivals';
import { useNotificationPermission } from './useBrowserPermission';
import { useInbox } from './useInbox';
import { useInboxAddress } from './useInboxAddress';
import { useIsHere, useOpenNotification } from './useOpenNotification';

/** Chat's notifications, and the conversation each is about (`/chat/<id>?thread=`). */
const CHAT_KINDS = new Set(['core.chat.mentioned', 'core.chat.direct', 'core.chat.missed_call']);

/** Core's alerts from the assistant and automations, told while the member works in erxes too. */
const isAgentAlert = ({ source, kind }: PersonalNotification) =>
  source === CORE_INBOX && /^core\.(assistant|automation)\./.test(kind);

const chatOf = ({ kind, link }: PersonalNotification) =>
  CHAT_KINDS.has(kind) ? /^\/chat\/([^/?]+)/.exec(link ?? '')?.[1] : undefined;

/** Whether a notification is news: one already reading its conversation here isn't told. */
const useIsNews = () => {
  const isHere = useIsHere();
  const isChatInFront = useChatInFront();

  return (item: PersonalNotification) => {
    if (!isInFront()) return true;

    if (isAgentAlert(item)) {
      return (
        item.kind !== 'core.assistant.reply' || !readingReply(item.entityId, item.data['answer'])
      );
    }

    const chat = chatOf(item);

    return chat !== undefined && !(isHere(item) && isChatInFront(chat));
  };
};

/** The popups on screen; turning them off, or leaving erxes, closes them. */
interface Popups {
  open: Set<Notification>;
  clicks: AbortController;
}

/**
 * Desktop notifications (the Browser channel in the notification settings): what comes from any
 * workspace pops up while erxes is in the background: hidden, or visible without the focus, as on
 * a second monitor. Assistant and automation alerts and chat messages from other conversations
 * also pop up in front. While the person is in another erxes tab, that one tells them; the tag is
 * the notification's id, so several tabs in the background show it once. Clicking opens it. Only
 * members write notifications, so a stranger's invitation never pops up.
 */
export const useDesktopPopups = () => {
  const navigate = useNavigate();
  const { page } = useInboxAddress();
  const { data } = useInbox();
  const permission = useNotificationPermission();
  const enabled = data?.browser === true && permission === 'granted';
  const text = useNotificationText();
  const isNews = useIsNews();
  const openNotification = useOpenNotification();
  const popups = useRef<Popups | null>(null);

  useEffect(announceFront, []);

  useEffect(() => {
    if (!enabled) return;

    const mine: Popups = { open: new Set(), clicks: new AbortController() };

    popups.current = mine;

    return () => {
      popups.current = null;
      mine.clicks.abort();

      for (const popup of mine.open) popup.close();
    };
  }, [enabled]);

  // The page as it is at the click, not as it was when the popup came.
  const open = useRef<(item: PersonalNotification) => void>(undefined);

  useEffect(() => {
    open.current = (item) => {
      window.focus();

      if (!item.link) void navigate(page);
      openNotification(item);
    };
  });

  return async (arrival: Arrival) => {
    const current = popups.current;

    if (!current || !('notification' in arrival) || !isNews(arrival.notification)) return;

    const { notification, workspace } = arrival;
    const { title, body } = text(notification);

    if ((await isAnotherInFront()) || current.clicks.signal.aborted) return;

    const logo = workspace?.logoUrl;

    const popup = new Notification(title, {
      body: [workspace?.name, body].filter(Boolean).join('\n') || undefined,
      tag: notification.id,
      icon: logo ? readImage(scopeCoreAddress(logo, workspace.orgId)) : '/favicon.ico',
    });

    current.open.add(popup);
    popup.addEventListener(
      'click',
      () => {
        open.current?.(notification);
        popup.close();
      },
      { signal: current.clicks.signal },
    );
  };
};
